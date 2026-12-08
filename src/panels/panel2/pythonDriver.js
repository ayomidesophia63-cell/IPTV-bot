const { chromium } = require('playwright');
const logger = require('../../utils/logger');

/**
 * Playwright driver for Panel 2 ("Python" - crazyupso.com Laravel/Xtream reseller panel).
 */
class PythonPanelDriver {
  /**
   * @param {object} config
   * @param {string} config.baseUrl - e.g. 'https://prnvq-xitz13p5ku.crazyupso.com'
   * @param {string} config.username
   * @param {string} config.password
   * @param {string} [config.streamHost='http://leymatv.xyz']
   * @param {string} [config.trialPlanId='996']
   */
  constructor(config) {
    this.panelType = 'python';
    this.baseUrl = (config.baseUrl || 'https://prnvq-xitz13p5ku.crazyupso.com').replace(/\/lines\/?$/, '').replace(/\/+$/, '');
    this.username = config.username;
    this.password = config.password;
    this.streamHost = (config.streamHost || 'http://leymatv.xyz').replace(/\/+$/, '');
    this.trialPlanId = config.trialPlanId || '996';
  }

  async createTrial({ notes = '' } = {}) {
    let browser = null;
    try {
      logger.info('[python] Launching browser...');
      browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
      });
      const context = await browser.newContext({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      });
      const page = await context.newPage();

      // 1. Login
      logger.info(`[python] Logging in at ${this.baseUrl}/ ...`);
      await page.goto(`${this.baseUrl}/`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForSelector('input[name="username"]', { timeout: 15000 });
      await page.fill('input[name="username"]', this.username);
      await page.fill('input[name="password"]', this.password);
      await Promise.all([
        page.waitForLoadState('networkidle', { timeout: 25000 }).catch(() => {}),
        page.click('button[type="submit"]'),
      ]);
      await page.waitForTimeout(1500);

      if (!page.url().includes('/lines') && !page.url().includes('/dashboard')) {
        throw new Error(`Python panel login failed at ${page.url()}`);
      }

      // 2. Navigate to Create Trial Line
      const createTrialUrl = `${this.baseUrl}/lines/create/1/line`;
      logger.info(`[python] Navigating to ${createTrialUrl}...`);
      await page.goto(createTrialUrl, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForSelector('#package', { timeout: 15000 });

      // Generate deterministic unique username so table lookup is exact
      const uniqueUser = `py${Date.now().toString(36).slice(-7)}`;
      await page.fill('input[name="username"]', uniqueUser);

      // 3. Select trial package via Select2
      logger.info(`[python] Selecting trial package ID=${this.trialPlanId}...`);
      await page.evaluate((pkgId) => {
        window.$('#package').val(pkgId).trigger('change');
      }, this.trialPlanId);

      // Wait for bouquets AJAX & Save button to appear
      await page.waitForSelector('.savebutton', { state: 'visible', timeout: 15000 });
      await page.waitForTimeout(1000);

      const expDateVal = await page.$eval('input[name="expire_date"]', el => el.value).catch(() => '');

      // 4. Optional description/notes
      if (notes) {
        await page.fill('textarea[name="description"]', notes).catch(() => {});
      }

      // 5. Click Save and wait for POST + redirect away from /lines/create/...
      logger.info(`[python] Submitting trial for username=${uniqueUser}...`);
      await Promise.all([
        page.waitForURL(u => !u.pathname.includes('/create'), { timeout: 25000 }).catch(() => {}),
        page.click('.savebutton'),
      ]);
      await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(1500);

      if (!page.url().endsWith('/lines')) {
        await page.goto(`${this.baseUrl}/lines`, { waitUntil: 'networkidle', timeout: 30000 });
      }

      // Wait for DataTables AJAX rows to populate
      await page.waitForSelector('#datatable-lines tbody tr td', { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(1000);

      // 6. Search the created username in DataTables
      const searchBox = page.locator('input[placeholder="Search Users..."], #user_search').first();
      if (await searchBox.isVisible().catch(() => false)) {
        await searchBox.fill(uniqueUser);
        await searchBox.dispatchEvent('keyup');
        await page.waitForTimeout(2500);
      }

      const rowData = await page.evaluate((targetUser) => {
        const rows = Array.from(document.querySelectorAll('#datatable-lines tbody tr'));
        for (const row of rows) {
          const cells = Array.from(row.querySelectorAll('td')).map(td => td.innerText.trim());
          if (cells.some(c => c.includes(targetUser))) {
            return cells;
          }
        }
        // Fallback: first row if DataTables already filtered
        const first = rows[0];
        return first ? Array.from(first.querySelectorAll('td')).map(td => td.innerText.trim()) : [];
      }, uniqueUser);

      logger.info(`[python] Row extracted: ${JSON.stringify(rowData.slice(0, 5))}`);

      // Table columns: ID | Username | Password | Expire date | Notes | ...
      const username = (rowData[1] || uniqueUser).split('\n')[0].trim();
      const password = (rowData[2] || '').split('\n')[0].trim();
      const expiresDate = (rowData[3] || expDateVal || '').split('\n')[0].trim();

      if (!password) {
        throw new Error(`Created line ${uniqueUser} on Python panel, but password could not be read from /lines table.`);
      }

      const now = new Date();
      return {
        success: true,
        data: {
          username,
          password,
          m3uLink: `${this.streamHost}/get.php?username=${username}&password=${password}&type=m3u_plus&output=ts`,
          createdDate: now.toISOString().slice(0, 10),
          expiresDate,
          extractedAt: now.toISOString(),
        },
      };
    } catch (err) {
      logger.error(`[python] Trial creation failed: ${err.message}`);
      return { success: false, error: err.message };
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  }

  async searchCustomer(targetUsername) {
    let browser = null;
    try {
      browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
      });
      const page = await browser.newPage();
      await page.goto(`${this.baseUrl}/`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForSelector('input[name="username"]', { timeout: 15000 });
      await page.fill('input[name="username"]', this.username);
      await page.fill('input[name="password"]', this.password);
      await Promise.all([
        page.waitForLoadState('networkidle', { timeout: 25000 }).catch(() => {}),
        page.click('button[type="submit"]'),
      ]);
      await page.goto(`${this.baseUrl}/lines`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForSelector('#datatable-lines tbody tr td', { timeout: 20000 }).catch(() => {});
      const searchBox = page.locator('input[placeholder="Search Users..."], #user_search').first();
      if (await searchBox.isVisible().catch(() => false)) {
        await searchBox.fill(targetUsername);
        await searchBox.dispatchEvent('keyup');
        await page.waitForTimeout(2500);
      }
      const cells = await page.$$eval('#datatable-lines tbody tr:first-child td', tds => tds.map(td => td.innerText.trim()));
      const foundUser = (cells[1] || '').split('\n')[0].trim();
      if (!foundUser || !foundUser.toLowerCase().includes(targetUsername.toLowerCase())) {
        return { success: false, error: `Customer "${targetUsername}" not found on python.` };
      }
      const password = (cells[2] || '').split('\n')[0].trim();
      return {
        success: true,
        data: {
          panel: 'python',
          username: foundUser,
          password,
          expiresDate: (cells[3] || '').split('\n')[0].trim(),
          notes: cells[4] || '',
          m3uLink: password ? `${this.streamHost}/get.php?username=${foundUser}&password=${password}&type=m3u_plus&output=ts` : null,
        },
      };
    } catch (err) {
      return { success: false, error: err.message };
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  }
}

module.exports = PythonPanelDriver;
