require('dotenv').config();
const logger = require('../utils/logger');
const selectors = require('../panels/panel1/selectors');

/**
 * Quick MAG — Search for a line by MAC address and retrieve device info.
 * Accessed via the "Quick MAG" button on the Manage Lines page.
 */
class QuickMacService {
  constructor(page) {
    this.page = page;
  }

  /**
   * @param {{ mac: string }} payload
   * @returns {{ success: boolean, data?: object, error?: string }}
   */
  async execute({ mac }) {
    if (!mac) return { success: false, error: 'MAC address is required for Quick MAG.' };

    try {
      logger.info(`Quick MAG: looking up MAC "${mac}"...`);
      await this._goToManageLines();

      // Type the MAC into the search box
      await this.page.fill(selectors.manageLines.searchInput, mac);
      await this.page.waitForTimeout(1000);

      // Click "Quick MAG" button
      await this.page.click(selectors.manageLines.quickMagButton);
      await this.page.waitForTimeout(1500);

      // Extract result
      const result = await this._extractResult();
      if (!result) throw new Error('No result found after Quick MAG action.');

      logger.info(`✅ Quick MAG result retrieved for MAC "${mac}".`);
      return { success: true, data: result };

    } catch (error) {
      logger.error(`Quick MAG failed: ${error.message}`);
      await this.page.screenshot({ path: 'logs/quickmag_error.png' }).catch(() => {});
      return { success: false, error: error.message };
    }
  }

  async _goToManageLines() {
    const currentUrl = this.page.url();
    if (!currentUrl.includes('manage-lines')) {
      await this.page.goto(selectors.manageLines.pageUrl, { waitUntil: 'networkidle' });
      await this.page.waitForSelector(selectors.manageLines.searchInput, { timeout: 15000 });
    }
  }

  async _extractResult() {
    // Look for dialog or inline result with MAC-related info
    const resultSelectors = ['[role="dialog"]', 'dialog', '.result-panel', 'table tbody tr'];
    for (const sel of resultSelectors) {
      try {
        await this.page.waitForSelector(sel, { timeout: 5000 });
        const text = await this.page.$eval(sel, el => el.innerText?.trim()?.slice(0, 500));
        if (text) return { raw: text };
      } catch {
        // try next
      }
    }
    return null;
  }
}

module.exports = QuickMacService;
