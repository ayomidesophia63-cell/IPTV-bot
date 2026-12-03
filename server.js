require('dotenv').config();
const express = require('express');
const cors = require('cors');
const TrialRunner = require('./src/trials/trialRunner');
const metaClient = require('./src/whatsapp/metaClient');
const { classifyMessage, buildReply } = require('./src/whatsapp/messageRouter');
const logger = require('./src/utils/logger');

const app = express();
app.use(express.json());
app.use(cors());

const VERIFY_TOKEN = process.env.META_WEBHOOK_VERIFY_TOKEN || 'iptv_secret_webhook_verify_token_2026';

// Prevent duplicate webhook deliveries or simultaneous double-clicks from burning extra trials
const processedMessageIds = new Set();
const inFlightCustomers = new Set();
const recentTrialTimestamps = new Map();
const customerLanguages = new Map(); // French-first per-customer language memory
const TRIAL_COOLDOWN_MS = 60 * 1000; // 60-second double-send guard

// ── Health Check ─────────────────────────────────────────────────────────────
app.get('/', (req, res) => {
  res.json({
    status: 'online',
    service: 'IPTV Automation & WhatsApp Bot',
    phoneId: process.env.META_PHONE_NUMBER_ID,
    timestamp: new Date().toISOString()
  });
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
  // Always return 200 OK immediately so Meta doesn't retry
  res.status(200).send('EVENT_RECEIVED');

  try {
    const body = req.body;
    if (body.object !== 'whatsapp_business_account') return;

    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value;
        const messages = value?.messages;

        if (!messages || messages.length === 0) continue;

        const message = messages[0];
        const from = message.from; // Customer's phone number
        const messageId = message.id;
        const messageType = message.type;
        const textBody = message.text?.body?.trim() || '';

        // Deduplicate Meta webhook retries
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

        logger.info(`📩 Incoming WhatsApp from ${from}: "${textBody}" (type: ${messageType})`);

        // Mark message as read
        await metaClient.markAsRead(messageId).catch(() => {});

        const previousLang = customerLanguages.get(from) || 'fr';
        const { action, lang } = classifyMessage(textBody, messageType, previousLang);
        customerLanguages.set(from, lang);
        logger.info(`🧭 Classified message from ${from} -> action=${action}, lang=${lang}`);

        if (action === 'create_trial') {
          const lastTrialAt = recentTrialTimestamps.get(from) || 0;
          if (inFlightCustomers.has(from) || Date.now() - lastTrialAt < TRIAL_COOLDOWN_MS) {
            logger.info(`⏳ Skipping duplicate/cooldown trial request for ${from}`);
            await metaClient.sendTextMessage(
              from,
              lang === 'fr'
                ? '⏳ Votre essai est déjà en cours de création (ou vient d\'être envoyé). Veuillez patienter un instant !'
                : '⏳ Your trial is already being generated (or was just sent). Please give it a moment!'
            ).catch(() => {});
            continue;
          }

          inFlightCustomers.add(from);
          try {
            await metaClient.sendTextMessage(
              from,
              lang === 'fr'
                ? '🎉 Demande d\'essai gratuit 24h reçue !\n\n⏳ Veuillez patienter environ 30 secondes pendant la génération de vos identifiants...'
                : '🎉 We received your request for a free 24-hour IPTV trial!\n\n⏳ Please wait about 30 seconds while our automated system generates your live credentials...'
            ).catch(err => logger.error(`Ack error: ${err.message}`));

            const result = await TrialRunner.run({
              duration: '24h',
              notes: `WhatsApp Customer +${from}`,
              lang
            });

            if (result.success) {
              recentTrialTimestamps.set(from, Date.now());
            }

            await metaClient.sendTextMessage(from, result.formattedMessage)
              .catch(err => logger.error(`Send trial error: ${err.message}`));
          } finally {
            inFlightCustomers.delete(from);
          }
        } else {
          // Greeting or customer enquiry -> helpful feedback WITHOUT creating a trial
          const replyText = buildReply(action, lang);
          await metaClient.sendTextMessage(from, replyText)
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
  const customerPhone = req.body.phone || req.body.customer_number || 'Unknown Call/API Customer';

  try {
    const result = await TrialRunner.run({
      duration: '24h',
      notes: `Voice Agent: ${customerPhone}`
    });

    if (!result.success) {
      return res.status(500).json({
        success: false,
        error: result.error || 'Failed to create trial'
      });
    }

    res.json({
      success: true,
      message: 'Trial created successfully!',
      credentials: {
        username: result.data.username,
        password: result.data.password,
        m3uLink: result.data.m3uLink,
        expires: result.data.expiresDate
      },
      text_summary: `Your IPTV username is ${result.data.username}, and password is ${result.data.password}.`
    });
  } catch (error) {
    logger.error(`Retell API Error: ${error.message}`);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n======================================================`);
  console.log(`🚀 IPTV Bot & WhatsApp Server Running on Port ${PORT}`);
  console.log(`📱 WhatsApp Number ID: ${process.env.META_PHONE_NUMBER_ID}`);
  console.log(`🔗 Webhook Endpoint: /webhook (Verify Token: ${VERIFY_TOKEN})`);
  console.log(`📞 Retell.AI Endpoint: /api/create-trial`);
  console.log(`======================================================\n`);
});
