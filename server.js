require('dotenv').config();
const express = require('express');
const cors = require('cors');
const db = require('./src/db/database');
const TrialRunner = require('./src/trials/trialRunner');
const metaClient = require('./src/whatsapp/metaClient');
const { classifyMessage, buildReply, getDeviceTip } = require('./src/whatsapp/messageRouter');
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

// ── Simple Admin Dashboard (for Ley to edit messages & default panel order) ──
app.get('/admin', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>IPTV Bot Settings</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #0f172a; color: #e2e8f0; margin: 0; padding: 24px; }
    .card { max-width: 720px; margin: 0 auto 20px; background: #1e293b; border-radius: 12px; padding: 20px; box-shadow: 0 4px 20px rgba(0,0,0,0.3); }
    h1, h2 { margin-top: 0; color: #f8fafc; }
    label { display: block; font-size: 13px; color: #94a3b8; margin: 12px 0 6px; }
    input, textarea, select { width: 100%; box-sizing: border-box; background: #0f172a; color: #f8fafc; border: 1px solid #334155; border-radius: 8px; padding: 10px; font-size: 14px; }
    textarea { min-height: 80px; resize: vertical; }
    button { margin-top: 16px; background: #22c55e; color: #052e16; font-weight: 700; border: none; padding: 12px 20px; border-radius: 8px; cursor: pointer; font-size: 14px; }
    button:hover { background: #16a34a; }
    .status { margin-top: 10px; font-size: 13px; color: #4ade80; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 8px; border-bottom: 1px solid #334155; }
  </style>
</head>
<body>
  <div class="card">
    <h1>🎛️ IPTV Bot Settings</h1>
    <label>Default Panel Priority (first = default, next = automatic fallback):</label>
    <select id="primaryPanel">
      <option value="leyma-python,leyma-redfoxx,leyma-amigo8k">Python → Redfoxx → Amigo8k (Recommended)</option>
      <option value="leyma-redfoxx,leyma-python,leyma-amigo8k">Redfoxx → Python → Amigo8k</option>
      <option value="leyma-amigo8k,leyma-python,leyma-redfoxx">Amigo8k → Python → Redfoxx</option>
    </select>
    <label>Custom French Greeting (leave blank for built-in default):</label>
    <textarea id="greeting_fr" placeholder="👋 Bonjour ! ..."></textarea>
    <label>Custom English Greeting (leave blank for built-in default):</label>
    <textarea id="greeting_en" placeholder="👋 Hello! ..."></textarea>
    <label>Custom French "Ask TV/Device" Prompt (leave blank for built-in default):</label>
    <textarea id="ask_device_fr" placeholder="📺 Sur quel appareil / TV ..."></textarea>
    <label>Custom English "Ask TV/Device" Prompt (leave blank for built-in default):</label>
    <textarea id="ask_device_en" placeholder="📺 Which TV or device ..."></textarea>
    <button onclick="saveSettings()">Save Settings</button>
    <div id="status" class="status"></div>
  </div>
  <div class="card">
    <h2>📋 Recent Trials</h2>
    <table><thead><tr><th>Time</th><th>Customer</th><th>Panel</th><th>Username</th><th>Status</th></tr></thead><tbody id="trialsBody"></tbody></table>
  </div>
  <script>
    const key = new URLSearchParams(location.search).get('key') || '';
    const headers = key ? { 'Content-Type': 'application/json', 'x-admin-key': key } : { 'Content-Type': 'application/json' };
    async function load() {
      const s = await fetch('/api/admin/settings' + (key ? '?key=' + encodeURIComponent(key) : '')).then(r => r.json());
      if (s.settings) {
        const orderStr = (s.settings.default_panel_order || []).join(',');
        const sel = document.getElementById('primaryPanel');
        if ([...sel.options].some(o => o.value === orderStr)) sel.value = orderStr;
        document.getElementById('greeting_fr').value = s.settings.greeting_fr || '';
        document.getElementById('greeting_en').value = s.settings.greeting_en || '';
        document.getElementById('ask_device_fr').value = s.settings.ask_device_fr || '';
        document.getElementById('ask_device_en').value = s.settings.ask_device_en || '';
      }
      const t = await fetch('/api/admin/trials' + (key ? '?key=' + encodeURIComponent(key) : '')).then(r => r.json());
      document.getElementById('trialsBody').innerHTML = (t.trials || []).slice(0, 20).map(x =>
        '<tr><td>' + new Date(x.created_at).toLocaleString() + '</td><td>' + (x.customer_phone || '-') + '</td><td>' + x.panel_type + '</td><td>' + (x.username || '-') + '</td><td>' + x.status + '</td></tr>'
      ).join('');
    }
    async function saveSettings() {
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          default_panel_order: document.getElementById('primaryPanel').value.split(','),
          greeting_fr: document.getElementById('greeting_fr').value,
          greeting_en: document.getElementById('greeting_en').value,
          ask_device_fr: document.getElementById('ask_device_fr').value,
          ask_device_en: document.getElementById('ask_device_en').value,
        })
      }).then(r => r.json());
      document.getElementById('status').textContent = res.success ? '✅ Settings saved!' : ('❌ ' + res.error);
    }
    load();
  </script>
</body>
</html>`);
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
