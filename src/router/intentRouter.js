class IntentRouter {
  constructor(trialService, accountService) {
    this.trialService = trialService;
    this.accountService = accountService;
  }

  async route(request) {
    const { intent, payload } = request;

    switch (intent) {
      case 'new_trial':
        return await this.trialService.create24HourTrial();
      case 'quick_mac':
        return await this.accountService.quickMac(payload);
      case 'quick_m3u':
        return await this.accountService.quickM3u(payload);
      default:
        return {
          success: false,
          error: `Unknown intent: ${intent}`
        };
    }
  }
}

module.exports = IntentRouter;
