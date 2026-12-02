require('dotenv').config();
const logger = require('./src/utils/logger');
const AuthModule = require('./src/auth/login');
const TrialService = require('./src/trials/createTrial');
const QuickMacService = require('./src/accounts/quickMac');
const QuickM3uService = require('./src/accounts/quickM3u');
const IntentRouter = require('./src/router/intentRouter');
const ResponseHandler = require('./src/responses/responseHandler');

async function main() {
  logger.info('Starting IPTV Automation Service...');

  // Initialize Config
  const config = {
    PORTAL_URL: process.env.PORTAL_URL,
    PORTAL_USERNAME: process.env.PORTAL_USERNAME,
    PORTAL_PASSWORD: process.env.PORTAL_PASSWORD,
  };

  // Step 1: Authenticate
  const auth = new AuthModule(config);
  const authResult = await auth.login();

  if (!authResult.success) {
    logger.error('Failed to start automation due to login failure');
    process.exit(1);
  }

  const { page } = authResult;

  // Step 2: Initialize Services
  const trialService = new TrialService(page);
  const accountService = {
    quickMac: (payload) => new QuickMacService(page).execute(payload),
    quickM3u: (payload) => new QuickM3uService(page).execute(payload),
  };
  
  const router = new IntentRouter(trialService, accountService);

  // --- Example: Simulating an incoming request ---
  const incomingRequest = {
    intent: 'new_trial',
    payload: { notes: 'Test 24h trial via automation' }
  };

  logger.info('Received simulated request', { intent: incomingRequest.intent });

  // Step 3: Route Request & Execute
  const result = await router.route(incomingRequest);

  // Step 4: Generate Response
  const response = ResponseHandler.generateResponse(result, incomingRequest.intent);
  
  logger.info('Automation cycle complete. Generated Response:\n' + response);

  // Cleanup
  await auth.close();
}

main().catch(err => logger.error('Unhandled exception in main', { error: err.message }));
