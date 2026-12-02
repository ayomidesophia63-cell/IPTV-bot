require('dotenv').config();
const logger = require('../utils/logger');
const selectors = require('../panels/panel1/selectors');

/**
 * Quick M3U — Search for a line by username/ID and retrieve its M3U link.
 * Accessed via the "Quick M3U" button on the Manage Lines page.
 */
class QuickM3uService {
  constructor(page) {
    this.page = page;
  }

  /**
   * @param {{ username: string }} payload
   * @returns {{ success: boolean, data?: object, error?: string }}
   */
  async execute({ username }) {
    if (!username) return { success: false, error: 'Username is required for Quick M3U.' };

    try {
      logger.info(`Quick M3U: looking up "${username}"...`);
      await this._goToManageLines();

      // Type the username into the search box
      await this.page.fill(selectors.manageLines.searchInput, username);
      await this.page.waitForTimeout(1000); // Debounce/search delay

      // Click "Quick M3U" button
      await this.page.click(selectors.manageLines.quickM3UButton);
      await this.page.waitForTimeout(1500);

      // Extract result (dialog / inline)
      const m3uLink = await this._extractM3ULink();
      if (!m3uLink) throw new Error('M3U link not found after Quick M3U action.');

      logger.info(`✅ Quick M3U retrieved for "${username}".`);
      return {
        success: true,
        data: { username, m3uLink },
      };

    } catch (error) {
      logger.error(`Quick M3U failed: ${error.message}`);
      await this.page.screenshot({ path: 'logs/quickm3u_error.png' }).catch(() => {});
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

  async _extractM3ULink() {
    // Try direct <a href*="get.php"> link in the result
    const link = await this.page.$eval(
      'a[href*="get.php"]',
      el => el.href
    ).catch(() => null);
    if (link) return link;

    // Try text content that looks like an M3U URL
    const allText = await this.page.content();
    const match = allText.match(/http[s]?:\/\/[^\s"<>]+get\.php\?[^\s"<>]+/i);
    return match ? match[0] : null;
  }
}

module.exports = QuickM3uService;
