require('dotenv').config();
const express = require('express');
const cors = require('cors');
const db = require('./src/db/database');
const TrialRunner = require('./src/trials/trialRunner');
const PanelFactory = require('./src/panels/panelFactory');
const metaClient = require('./src/whatsapp/metaClient');
const { classifyMessage, buildReply, getDeviceTip } = require('./src/whatsapp/messageRouter');
const { summarizeTranscript } = require('./src/reports/summarizer');
const { renderAdminDashboardHtml } = require('./src/admin/dashboardHtml');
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
const awaitingDeviceChoice = new Set();
const lastPanelByCustomer = new Map();
const TRIAL_COOLDOWN_MS = 60 * 1000;

function requireAdmin(req, res, next) {
  if (!ADMIN_API_KEY) return next();
  if (req.headers['x-admin-key'] !== ADMIN_API_KEY && req.query.key !== ADMIN_API_KEY) {
    return res.status(401).json({ success: false, error: 'Unauthorized' });
  }
  next();
}

async function resolveOrderedTenants(preferredSlug = null, excludeSlug = null) {
  const all = (await db.listTenants()).filter(t => t.is_active !== false);
  const settings = await db.getSettings();
  const order = settings.default_panel_order || ['leyma-python', 'leyma-redfoxx', 'leyma-amigo8k'];

  const ordered = [];
  if (preferredSlug) {
    const pref = all.find(t => t.slug === preferredSlug);
    if (pref) ordered.push(pref);
  }
  for (const slug of order) {
    const match = all.find(t => t.slug === slug);
    if (match && !ordered.some(x => x.slug === match.slug)) {
      ordered.push(match);
    }
  }
  for (const t of all) {
    if (!ordered.some(x => x.slug === t.slug)) ordered.push(t);
  }
  return excludeSlug ? ordered.filter(t => t.slug !== excludeSlug) : ordered;
}

// ── Health Check ─────────────────────────────────────────────────────────────
app.get('/', async (req, res) => {
  const tenants = await db.listTenants().catch(() => []);
  const settings = await db.getSettings().catch(() => ({}));
  res.json({
    status: 'online',
    service: 'IPTV Multi-Tenant SaaS & WhatsApp Bot',
    database: db.usePostgres ? 'postgresql' : 'local_json',
    activeTenants: tenants.filter(t => t.is_active !== false).length,
    defaultPanelOrder: settings.default_panel_order,
    timestamp: new Date().toISOString(),
  });
});

// ── Simple Admin Dashboard (for user/tenant management, reports & settings) ──
app.get('/admin', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(renderAdminDashboardHtml());
});

// ── Call & Meeting Reports + Retell Call Lifecycle Webhook ───────────────────
app.get('/api/admin/reports', requireAdmin, async (req, res) => {
  const reports = await db.listCallReports(50);
  res.json({ success: true, reports });
});

app.post('/api/admin/reports', requireAdmin, async (req, res) => {
  try {
    const transcript = req.body.transcript || '';
    const summary = req.body.summary || (await summarizeTranscript(transcript));
    const report = await db.saveCallReport({ ...req.body, summary });
    res.json({ success: true, report });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/admin/search-customer', requireAdmin, async (req, res) => {
  try {
    const { tenant_slug, username } = req.body;
    if (!username) return res.status(400).json({ success: false, error: 'username is required' });
    const tenant = (tenant_slug ? await db.getTenantBySlug(tenant_slug) : null) || (await db.getDefaultTenant());
    const result = await PanelFactory.searchCustomer(tenant, username);
    res.json(result);
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/retell-webhook', async (req, res) => {
  res.status(200).json({ received: true });
  try {
    const { event, call } = req.body || {};
    if (!call || (event !== 'call_ended' && event !== 'call_analyzed')) return;

    const transcript = call.transcript || '';
    const summary = call.call_analysis?.call_summary || (transcript ? await summarizeTranscript(transcript) : '');
    const durationSec = call.end_timestamp && call.start_timestamp
      ? Math.max(0, Math.round((call.end_timestamp - call.start_timestamp) / 1000))
      : 0;

    await db.saveCallReport({
      call_id: call.call_id,
      source: 'retell',
      caller_phone: call.from_number || call.to_number || 'Web Call',
      duration_seconds: durationSec,
      recording_url: call.recording_url || '',
      transcript,
      summary,
      sentiment: call.call_analysis?.user_sentiment || '',
    });
    logger.info(`🎙️ Saved Retell call report (${event}): ${call.call_id}`);
  } catch (err) {
    logger.error(`Retell webhook error: ${err.message}`);
  }
});

// ── Admin Multi-Tenant & Settings Endpoints ──────────────────────────────────
app.get('/api/admin/settings', requireAdmin, async (req, res) => {
  const settings = await db.getSettings();
  res.json({ success: true, settings });
});

app.post('/api/admin/settings', requireAdmin, async (req, res) => {
  try {
    const settings = await db.updateSettings(req.body);
    res.json({ success: true, settings });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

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

    const settings = await db.getSettings();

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

        const primaryTenant = (await db.getTenantByPhoneId(incomingPhoneId)) || (await db.getDefaultTenant());
        const metaCreds = {
          phoneId: primaryTenant?.whatsapp_phone_number_id || incomingPhoneId || process.env.META_PHONE_NUMBER_ID,
          token: primaryTenant?.meta_access_token || process.env.META_ACCESS_TOKEN,
        };

        logger.info(`📩 Incoming WhatsApp from ${from}: "${textBody}"`);
        await metaClient.markAsRead(messageId, metaCreds).catch(() => {});

        const customerKey = `${metaCreds.phoneId}:${from}`;
        const previousLang = customerLanguages.get(customerKey) || primaryTenant?.default_lang || 'fr';
        const isAwaitingDevice = awaitingDeviceChoice.has(customerKey);
        const { action, lang, tenantSlug, device } = classifyMessage(textBody, messageType, previousLang, isAwaitingDevice);
        customerLanguages.set(customerKey, lang);
        logger.info(`🧭 Classified ${from} -> action=${action}, lang=${lang}, device=${device || 'none'}, tenantSlug=${tenantSlug || 'auto'}`);

        if (action === 'ask_device') {
          awaitingDeviceChoice.add(customerKey);
          await metaClient.sendTextMessage(from, buildReply('ask_device', lang, settings), metaCreds)
            .catch(err => logger.error(`Ask device error: ${err.message}`));
        } else if (action === 'create_trial' || action === 'switch_server') {
          awaitingDeviceChoice.delete(customerKey);
          const excludeSlug = action === 'switch_server' && !tenantSlug ? lastPanelByCustomer.get(customerKey) : null;
          const orderedTenants = await resolveOrderedTenants(tenantSlug, excludeSlug);

          const lastTrialAt = recentTrialTimestamps.get(customerKey) || 0;
          if (inFlightCustomers.has(customerKey) || (action === 'create_trial' && Date.now() - lastTrialAt < TRIAL_COOLDOWN_MS)) {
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
              action === 'switch_server'
                ? (lang === 'fr'
                    ? '🔄 Pas de souci ! Je bascule vers un autre serveur et génère de nouveaux identifiants (~30 secondes)...'
                    : '🔄 No problem! Switching you to a backup server and generating fresh credentials (~30 seconds)...')
                : (lang === 'fr'
                    ? '🎉 Parfait ! Je génère votre essai gratuit (~30 secondes)...'
                    : '🎉 Got it! Generating your free trial now (~30 seconds)...'),
              metaCreds
            ).catch(err => logger.error(`Ack error: ${err.message}`));

            const result = await TrialRunner.runWithFallback({
              tenants: orderedTenants,
              duration: '24h',
              notes: `WhatsApp +${from}${device ? ` (${device})` : ''}`,
              lang,
            });

            const usedTenant = result.tenant || orderedTenants[0];
            if (usedTenant?.slug) lastPanelByCustomer.set(customerKey, usedTenant.slug);

            await db.logTrial({
              tenant_id: usedTenant?.id || null,
              customer_phone: from,
              channel: 'whatsapp',
              panel_type: usedTenant?.panel_type || 'python',
              username: result.data?.username || null,
              password: result.data?.password || null,
              m3u_link: result.data?.m3uLink || null,
              status: result.success ? 'success' : 'failed',
              error_message: result.error || null,
            }).catch(err => logger.error(`DB log error: ${err.message}`));

            if (result.success) {
              recentTrialTimestamps.set(customerKey, Date.now());
            }

            const tip = result.success && device ? `\n\n${getDeviceTip(device, lang)}` : '';
            await metaClient.sendTextMessage(from, `${result.formattedMessage}${tip}`, metaCreds)
              .catch(err => logger.error(`Send trial error: ${err.message}`));
          } finally {
            inFlightCustomers.delete(customerKey);
          }
        } else {
          awaitingDeviceChoice.delete(customerKey);
          const replyText = buildReply(action, lang, settings);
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
  const tenantSlug = args.tenant_slug || req.body.tenant_slug || req.query.tenant || null;
  const device = args.device || req.body.device || '';

  try {
    const orderedTenants = await resolveOrderedTenants(tenantSlug, null);
    const result = await TrialRunner.runWithFallback({
      tenants: orderedTenants,
      duration: '24h',
      notes: `Voice Agent: ${customerPhone}${device ? ` (${device})` : ''}`,
      lang: orderedTenants[0]?.default_lang || 'fr',
    });

    const usedTenant = result.tenant || orderedTenants[0];
    await db.logTrial({
      tenant_id: usedTenant?.id || null,
      customer_phone: customerPhone,
      channel: 'retell',
      panel_type: usedTenant?.panel_type || 'python',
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
      panel: usedTenant?.panel_type || 'python',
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
      console.log(`🎛️  Admin Settings UI: /admin`);
      console.log(`🔗 Webhook Endpoint: /webhook`);
      console.log(`📞 Retell.AI Endpoint: /api/create-trial`);
      console.log(`======================================================\n`);
    });
  })
  .catch((err) => {
    logger.error(`Failed to initialize database: ${err.message}`);
    process.exit(1);
  });
