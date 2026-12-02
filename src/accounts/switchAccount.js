require('dotenv').config();
const logger = require('../utils/logger');
const selectors = require('../panels/panel1/selectors');

/**
 * Switch Account — Opens the Switch Account dialog and selects the target account.
 * Uses the confirmed aria-label="Switch account" button.
 */
class SwitchAccountService {
  constructor(page) {
    this.page = page;
  }

  /**
   * @param {{ accountId?: string, accountName?: string }} payload
   */
  async execute({ accountId, accountName } = {}) {
    try {
      logger.info('Switch Account: opening dialog...');
      await this._goToManageLines();

      await this.page.click(selectors.manageLines.switchAccountButton);
      await this.page.waitForTimeout(1000);

      // Look for the account selection dialog
      const dialog = this.page.locator('[role="dialog"]');
      const dialogVisible = await dialog.isVisible().catch(() => false);
      if (!dialogVisible) throw new Error('Switch Account dialog did not open.');

      if (accountId || accountName) {
        const target = accountId || accountName;
        logger.info(`Selecting account: "${target}"`);

        // Try clicking on matching account option
        const option = dialog.locator(`text="${target}"`).first();
        const optionVisible = await option.isVisible().catch(() => false);
        if (!optionVisible) throw new Error(`Account "${target}" not found in switch dialog.`);
        await option.click();
        await this.page.waitForTimeout(1000);
      }

      logger.info('✅ Switch Account action completed.');
      const currentUrl = this.page.url();
      return {
        success: true,
        data: { message: 'Switch Account dialog opened.', currentUrl },
      };

    } catch (error) {
      logger.error(`Switch Account failed: ${error.message}`);
      await this.page.screenshot({ path: 'logs/switch_account_error.png' }).catch(() => {});
      return { success: false, error: error.message };
    }
  }

  async _goToManageLines() {
    const currentUrl = this.page.url();
    if (!currentUrl.includes('manage-lines')) {
      await this.page.goto(selectors.manageLines.pageUrl, { waitUntil: 'networkidle' });
      await this.page.waitForSelector(selectors.manageLines.switchAccountButton, { timeout: 15000 });
    }
  }
}

module.exports = SwitchAccountService;
