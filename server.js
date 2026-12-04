require('dotenv').config();
const express = require('express');
const cors = require('cors');
const db = require('./src/db/database');
const TrialRunner = require('./src/trials/trialRunner');
const metaClient = require('./src/whatsapp/metaClient');
const { classifyMessage, buildReply } = require('./src/whatsapp/messageRouter');
const logger = require('./src/utils/logger');

const app = express();
app.use(express.json());
app.use(cors());

const VERIFY_TOKEN = process.env.META_WEBHOOK_VERIFY_TOKEN || 'iptv_secret_webhook_verify_token_2026';
const ADMIN_API_KEY = process.env.ADMIN_API_KEY || '';

// Prevent duplicate webhook deliveries or simultaneous double-clicks from burning extra trials
const processedMessageIds = new Set();
const inFlightCustomers = new Set();
const recentTrialTimestamps = new Map();
const customerLanguages = new Map();
const awaitingPanelChoice = new Set();
const TRIAL_COOLDOWN_MS = 60 * 1000;

function requireAdmin(req, res, next) {
  if (!ADMIN_API_KEY) return next();
  if (req.headers['x-admin-key'] !== ADMIN_API_KEY) {
    return res.status(401).json({ success: false, error: 'Unauthorized' });
  }
  next();
}

// ── Health Check ─────────────────────────────────────────────────────────────
app.get('/', async (req, res) => {
  const tenants = await db.listTenants().catch(() => []);
  res.json({
    status: 'online',
    service: 'IPTV Multi-Tenant SaaS & WhatsApp Bot',
    database: db.usePostgres ? 'postgresql' : 'local_json',
    activeTenants: tenants.filter(t => t.is_active !== false).length,
    timestamp: new Date().toISOString(),
  });
});

// ── Admin Multi-Tenant Endpoints ─────────────────────────────────────────────
app.get('/api/admin/tenants', requireAdmin, async (req, res) => {
  const tenants = await db.listTenants();
  res.json({
    success: true,
    tenants: tenants.map(({ panel_password, meta_access_token, ...safe }) => safe),
  });
});

app.post('/api/admin/tenants', requireAdmin, async (req, res) => {
  try {
    const saved = await db.upsertTenant(req.body);
    const { panel_password, meta_access_token, ...safe } = saved;
    res.json({ success: true, tenant: safe });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.get('/api/admin/trials', requireAdmin, async (req, res) => {
  const trials = await db.listRecentTrials(100);
  res.json({ success: true, trials });
});

// ── Meta Webhook Verification (GET /webhook) ─────────────────────────────────
app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode && token) {
    if (mode === 'subscribe' && token === VERIFY_TOKEN) {
      logger.info('✅ Meta Webhook verified successfully!');
      return res.status(200).send(challenge);
    } else {
      logger.warn('❌ Webhook verification failed. Invalid token.');
      return res.sendStatus(403);
    }
  }
  res.sendStatus(400);
});

// ── Meta Webhook Event Receiver (POST /webhook) ──────────────────────────────
app.post('/webhook', async (req, res) => {
  res.status(200).send('EVENT_RECEIVED');

  try {
    const body = req.body;
    if (body.object !== 'whatsapp_business_account') return;

    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value;
        const incomingPhoneId = value?.metadata?.phone_number_id;
        const messages = value?.messages;

        if (!messages || messages.length === 0) continue;

        const message = messages[0];
        const from = message.from;
        const messageId = message.id;
        const messageType = message.type;
        const textBody = message.text?.body?.trim() || '';

        if (messageId) {
          if (processedMessageIds.has(messageId)) {
            logger.info(`⏭️ Ignoring duplicate messageId: ${messageId}`);
            continue;
          }
          processedMessageIds.add(messageId);
          if (processedMessageIds.size > 1000) {
            const oldest = processedMessageIds.values().next().value;
            processedMessageIds.delete(oldest);
          }
        }

        // Resolve tenant by incoming WhatsApp Phone Number ID
        const tenant = (await db.getTenantByPhoneId(incomingPhoneId)) || (await db.getDefaultTenant());
        const metaCreds = {
          phoneId: tenant?.whatsapp_phone_number_id || incomingPhoneId || process.env.META_PHONE_NUMBER_ID,
          token: tenant?.meta_access_token || process.env.META_ACCESS_TOKEN,
        };

        logger.info(`📩 Incoming WhatsApp from ${from} (tenant=${tenant?.slug || 'default'}, panel=${tenant?.panel_type || 'redfoxx'}): "${textBody}"`);

        await metaClient.markAsRead(messageId, metaCreds).catch(() => {});

        const customerKey = `${tenant?.slug || 'default'}:${from}`;
        const previousLang = customerLanguages.get(customerKey) || tenant?.default_lang || 'fr';
        const isAwaitingPanel = awaitingPanelChoice.has(customerKey);
        const { action, lang, tenantSlug } = classifyMessage(textBody, messageType, previousLang, isAwaitingPanel);
        customerLanguages.set(customerKey, lang);
        logger.info(`🧭 Classified message from ${from} -> action=${action}, lang=${lang}, tenantSlug=${tenantSlug || 'none'}`);

        if (action === 'ask_panel') {
          awaitingPanelChoice.add(customerKey);
          await metaClient.sendTextMessage(from, buildReply('ask_panel', lang), metaCreds)
            .catch(err => logger.error(`Ask panel error: ${err.message}`));
        } else if (action === 'create_trial') {
          awaitingPanelChoice.delete(customerKey);
          const targetTenant = (tenantSlug ? await db.getTenantBySlug(tenantSlug) : null) || tenant;
          const lastTrialAt = recentTrialTimestamps.get(customerKey) || 0;
          if (inFlightCustomers.has(customerKey) || Date.now() - lastTrialAt < TRIAL_COOLDOWN_MS) {
            logger.info(`⏳ Skipping duplicate/cooldown trial request for ${customerKey}`);
            await metaClient.sendTextMessage(
              from,
              lang === 'fr'
                ? '⏳ Votre essai est déjà en cours de création (ou vient d\'être envoyé). Veuillez patienter un instant !'
                : '⏳ Your trial is already being generated (or was just sent). Please give it a moment!',
              metaCreds
            ).catch(() => {});
            continue;
          }

          inFlightCustomers.add(customerKey);
          try {
            await metaClient.sendTextMessage(
              from,
              lang === 'fr'
                ? `🎉 Demande d'essai gratuit sur *${targetTenant?.name || 'Redfoxx'}* reçue !\n\n⏳ Veuillez patienter environ 30 secondes pendant la génération de vos identifiants...`
                : `🎉 We received your free trial request for *${targetTenant?.name || 'Redfoxx'}*!\n\n⏳ Please wait about 30 seconds while our automated system generates your live credentials...`,
              metaCreds
            ).catch(err => logger.error(`Ack error: ${err.message}`));

            const result = await TrialRunner.run({
              tenant: targetTenant,
              duration: '24h',
              notes: `WhatsApp +${from}`,
              lang,
            });

            await db.logTrial({
              tenant_id: targetTenant?.id || null,
              customer_phone: from,
              channel: 'whatsapp',
              panel_type: targetTenant?.panel_type || 'redfoxx',
              username: result.data?.username || null,
              password: result.data?.password || null,
              m3u_link: result.data?.m3uLink || null,
              status: result.success ? 'success' : 'failed',
              error_message: result.error || null,
            }).catch(err => logger.error(`DB log error: ${err.message}`));

            if (result.success) {
              recentTrialTimestamps.set(customerKey, Date.now());
            }

            await metaClient.sendTextMessage(from, result.formattedMessage, metaCreds)
              .catch(err => logger.error(`Send trial error: ${err.message}`));
          } finally {
            inFlightCustomers.delete(customerKey);
          }
        } else {
          awaitingPanelChoice.delete(customerKey);
          const replyText = buildReply(action, lang);
          await metaClient.sendTextMessage(from, replyText, metaCreds)
            .catch(err => logger.error(`Reply error: ${err.message}`));
        }
      }
    }
  } catch (err) {
    logger.error(`Error processing webhook: ${err.message}`);
  }
});

// ── Retell.AI / Custom Voice Function (POST /api/create-trial) ───────────────
app.post('/api/create-trial', async (req, res) => {
  logger.info('📞 API request to create trial (from Retell.AI or external system)...');
  const args = req.body.args || {};
  const customerPhone = args.phone || req.body.phone || req.body.customer_number || req.query.phone || 'Unknown Call/API Customer';
  const tenantSlug = args.tenant_slug || req.body.tenant_slug || req.query.tenant;

  try {
    const tenant = (tenantSlug ? await db.getTenantBySlug(tenantSlug) : null) || (await db.getDefaultTenant());
    const result = await TrialRunner.run({
      tenant,
      duration: '24h',
      notes: `Voice Agent: ${customerPhone}`,
      lang: tenant?.default_lang || 'fr',
    });

    await db.logTrial({
      tenant_id: tenant?.id || null,
      customer_phone: customerPhone,
      channel: 'retell',
      panel_type: tenant?.panel_type || 'redfoxx',
      username: result.data?.username || null,
      password: result.data?.password || null,
      m3u_link: result.data?.m3uLink || null,
      status: result.success ? 'success' : 'failed',
      error_message: result.error || null,
    }).catch(err => logger.error(`DB log error: ${err.message}`));

    if (!result.success) {
      return res.status(500).json({
        success: false,
        error: result.error || 'Failed to create trial',
      });
    }

    res.json({
      success: true,
      message: 'Trial created successfully!',
      panel: tenant?.panel_type || 'redfoxx',
      credentials: {
        username: result.data.username,
        password: result.data.password,
        m3uLink: result.data.m3uLink,
        expires: result.data.expiresDate,
      },
      text_summary: `Your IPTV username is ${result.data.username}, and password is ${result.data.password}.`,
    });
  } catch (error) {
    logger.error(`Retell API Error: ${error.message}`);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

const PORT = process.env.PORT || 3000;
db.init()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`\n======================================================`);
      console.log(`🚀 IPTV Multi-Tenant SaaS Server Running on Port ${PORT}`);
      console.log(`🗄️  Database: ${db.usePostgres ? 'PostgreSQL' : 'Local JSON (data/tenants.json)'}`);
      console.log(`🔗 Webhook Endpoint: /webhook`);
      console.log(`📞 Retell.AI Endpoint: /api/create-trial`);
      console.log(`🛠️  Admin Tenants API: /api/admin/tenants`);
      console.log(`======================================================\n`);
    });
  })
  .catch((err) => {
    logger.error(`Failed to initialize database: ${err.message}`);
    process.exit(1);
  });
