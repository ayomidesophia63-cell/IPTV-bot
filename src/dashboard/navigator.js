const logger = require('../utils/logger');
const selectors = require('../panels/panel1/selectors');

class DashboardNavigator {
  constructor(page) {
    this.page = page;
  }

  async goToManageLines() {
    logger.info('Navigating to manage lines...');
    try {
      await this.page.goto(process.env.PORTAL_URL, { waitUntil: 'networkidle' });
      return true;
    } catch (err) {
      logger.error('Failed to navigate to manage lines', { error: err.message });
      return false;
    }
  }
}

module.exports = DashboardNavigator;
