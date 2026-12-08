const { chromium } = require('playwright');
const logger = require('../utils/logger');

const DEFAULT_TRIAL_PLANS = {
  redfoxx: { '24h': '1637', '12h': '1636', '6h': '1635', '3h': '1634', '1h': '1633' },
  amigo8k: { '24h': '1624', '12h': '1623', '6h': '1622', '3h': '1621', '1h': '1620' },
};

/**
 * Shared Playwright driver for Next.js CMS IPTV panels (Redfoxx & Amigo8k).
 */
class CmsPanelDriver {
  /**
   * @param {object} config
   * @param {'redfoxx'|'amigo8k'} config.panelType
   * @param {string} config.baseUrl - e.g. 'https://cms.redfoxx.me' or 'https://cms.amigo8k.org'
   * @param {string} config.username
   * @param {string} config.password
   * @param {string} [config.streamHost]
   * @param {string} [config.trialPlanId] - Optional override for default 24h plan option value
   */
  constructor(config) {
    this.panelType = config.panelType || 'redfoxx';
    this.baseUrl = (config.baseUrl || '').replace(/\/+$/, '');
    this.username = config.username;
    this.password = config.password;
    this.streamHost = (config.streamHost || '').replace(/\/+$/, '');
    this.trialPlanId = config.trialPlanId || '';
  }

  async createTrial({ duration = '24h', notes = '' } = {}) {
    let browser = null;
    let page = null;
    try {
      logger.info(`[${this.panelType}] Launching browser...`);
      browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
      });
      const context = await browser.newContext({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      });
      page = await context.newPage();

      // 1. Login
      const loginUrl = `${this.baseUrl}/en/login`;
      logger.info(`[${this.panelType}] Logging in at ${loginUrl}...`);
      await page.goto(loginUrl, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForSelector('#username', { timeout: 15000 });
      await page.fill('#username', this.username);
      await page.fill('#password', this.password);
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle', timeout: 30000 }).catch(() => {}),
        page.click('button[type="submit"]'),
      ]);
      await page.waitForTimeout(1000);

      if (page.url().includes('/login')) {
        throw new Error(`Login failed on ${this.panelType} (${page.url()})`);
      }

      // 2. Navigate to Create Line
      const createLineUrl = `${this.baseUrl}/en/dashboard/create-line`;
      logger.info(`[${this.panelType}] Navigating to ${createLineUrl}...`);
      await page.goto(createLineUrl, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForSelector('button:has-text("Generate")', { timeout: 15000 });

      // 3. Generate username
      await page.click('button:has-text("Generate")');
      await page.waitForTimeout(800);
      const generatedUsername = await page.$eval('input[name="username"]', el => el.value).catch(() => '');
      logger.info(`[${this.panelType}] Username generated: ${generatedUsername || '(auto)'}`);

      // 4. Select trial plan
      const planMap = DEFAULT_TRIAL_PLANS[this.panelType] || DEFAULT_TRIAL_PLANS.redfoxx;
      const planValue = this.trialPlanId || planMap[duration] || planMap['24h'];
      await page.selectOption('select', { value: planValue });
      await page.waitForTimeout(600);

      // 5. Select ALL bouquets (Live Channels, Movies, Series)
      const selectAllBtns = await page.$$('button:has-text("Select All")');
      logger.info(`[${this.panelType}] Found ${selectAllBtns.length} "Select All" button(s).`);
      for (let i = 0; i < selectAllBtns.length; i++) {
        await selectAllBtns[i].click();
        await page.waitForTimeout(400);
      }

      // 6. Optional notes
      if (notes) {
        const notesInput = page.locator('label:has-text("NOTES") ~ * textarea, label:has-text("NOTES") ~ * input').first();
        if (await notesInput.isVisible().catch(() => false)) {
          await notesInput.fill(notes);
        }
      }

      // 7. Submit
      logger.info(`[${this.panelType}] Submitting trial creation...`);
      await page.click('button:has-text("Confirm")');

      await Promise.race([
        page.waitForSelector('text="Line created"', { timeout: 20000 }),
        page.waitForURL('**/manage-lines**', { timeout: 20000 }),
      ]).catch(() => {});

      const modalVisible = await page.locator('text="Line created"').isVisible().catch(() => false);
      let credentials = null;

      if (modalVisible) {
        credentials = await this._extractFromModal(page, generatedUsername);
      }

      if (!credentials || !credentials.username || !credentials.password) {
        const goToLinesBtn = page.locator('button:has-text("Go to lines")');
        if (await goToLinesBtn.isVisible().catch(() => false)) {
          await goToLinesBtn.click();
          await page.waitForURL('**/manage-lines**', { timeout: 15000 }).catch(() => {});
        } else if (!page.url().includes('manage-lines')) {
          await page.goto(`${this.baseUrl}/en/dashboard/manage-lines`, { waitUntil: 'networkidle', timeout: 30000 });
        }
        await page.waitForTimeout(1500);
        credentials = await this._extractFromTable(page, generatedUsername);
      }

      if (!credentials || !credentials.username || !credentials.password) {
        throw new Error('Trial submitted but credentials could not be extracted.');
      }

      logger.info(`[${this.panelType}] ✅ Trial created: username=${credentials.username}`);
      return { success: true, data: credentials };
    } catch (err) {
      logger.error(`[${this.panelType}] Trial creation failed: ${err.message}`);
      return { success: false, error: err.message };
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  }

  async _extractFromModal(page, generatedUsername) {
    await page.waitForTimeout(500);
    const extracted = await page.evaluate((fallbackUser) => {
      let container = document.querySelector('[role="dialog"]');
      if (!container) {
        const heading = Array.from(document.querySelectorAll('*')).find(
          el => el.children.length === 0 && el.textContent.trim() === 'Line created'
        );
        let cur = heading?.parentElement;
        while (cur && cur !== document.body) {
          if ((cur.innerText || '').includes('Password') && (cur.innerText || '').includes('Username')) {
            container = cur;
            break;
          }
          cur = cur.parentElement;
        }
      }
      if (!container) container = document.body;

      const lines = (container.innerText || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      const valueAfter = (label) => {
        const idx = lines.findIndex(l => l.toLowerCase() === label.toLowerCase());
        return idx !== -1 && idx + 1 < lines.length ? lines[idx + 1] : '';
      };

      const host = valueAfter('Host') || '';
      const username = valueAfter('Username') || fallbackUser || '';
      const password = valueAfter('Password') || '';
      const rawM3U = valueAfter('M3U playlist') || '';
      const fullM3U = (!rawM3U.includes('...') && rawM3U.includes('get.php')) ? rawM3U : '';

      return { host, username, password, fullM3U };
    }, generatedUsername);

    const now = new Date();
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const host = extracted.host || this.streamHost;
    return {
      username: extracted.username,
      password: extracted.password,
      m3uLink: extracted.fullM3U || (host ? `${host}/get.php?username=${extracted.username}&password=${extracted.password}&type=m3u_plus&output=ts` : null),
      createdDate: now.toISOString().slice(0, 10),
      expiresDate: expires.toISOString().slice(0, 10),
      extractedAt: now.toISOString(),
    };
  }

  async searchCustomer(targetUsername) {
    let browser = null;
    try {
      browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
      });
      const page = await browser.newPage();
      await page.goto(`${this.baseUrl}/en/login`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForSelector('#username', { timeout: 15000 });
      await page.fill('#username', this.username);
      await page.fill('#password', this.password);
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle', timeout: 30000 }).catch(() => {}),
        page.click('button[type="submit"]'),
      ]);
      await page.goto(`${this.baseUrl}/en/dashboard/manage-lines`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForSelector('table tbody tr', { timeout: 15000 });
      const searchBox = await page.$('input[placeholder="Username or ID..."]');
      if (searchBox) {
        await searchBox.fill(targetUsername);
        await page.waitForTimeout(1500);
      }
      const cells = await page.$$eval('table tbody tr:first-child td', tds => tds.map(td => td.innerText.trim()));
      const foundUser = (cells[0] || '').split('\n')[0].trim();
      if (!foundUser || !foundUser.toLowerCase().includes(targetUsername.toLowerCase())) {
        return { success: false, error: `Customer "${targetUsername}" not found on ${this.panelType}.` };
      }
      return {
        success: true,
        data: {
          panel: this.panelType,
          username: foundUser,
          password: cells[1] || '',
          createdDate: cells[2] || '',
          expiresDate: cells[3] || '',
          notes: cells[4] || '',
          status: (cells[7] || '').replace(/\s+/g, ' '),
          m3uLink: this.streamHost && cells[1]
            ? `${this.streamHost}/get.php?username=${foundUser}&password=${cells[1]}&type=m3u_plus&output=ts`
            : null,
        },
      };
    } catch (err) {
      return { success: false, error: err.message };
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  }

  async _extractFromTable(page, generatedUsername) {
    await page.waitForSelector('table tbody tr', { timeout: 10000 });
    if (generatedUsername) {
      const searchBox = await page.$('input[placeholder="Username or ID..."]');
      if (searchBox) {
        await searchBox.fill(generatedUsername);
        await page.waitForTimeout(1200);
      }
    }
    const cells = await page.$$eval('table tbody tr:first-child td', tds => tds.map(td => td.innerText.trim()));
    const username = (cells[0] || generatedUsername || '').split('\n')[0].trim();
    const password = cells[1] || '';
    return {
      username,
      password,
      m3uLink: this.streamHost && username && password
        ? `${this.streamHost}/get.php?username=${username}&password=${password}&type=m3u_plus&output=ts`
        : null,
      createdDate: cells[2] || '',
      expiresDate: cells[3] || '',
      extractedAt: new Date().toISOString(),
    };
  }
}

module.exports = CmsPanelDriver;
