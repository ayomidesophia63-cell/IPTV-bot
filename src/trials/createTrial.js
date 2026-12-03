require('dotenv').config();
const logger = require('../utils/logger');
const selectors = require('../panels/panel1/selectors');

const CREATE_LINE_URL = 'https://cms.redfoxx.me/en/dashboard/create-line';
const MANAGE_LINES_URL = 'https://cms.redfoxx.me/en/dashboard/manage-lines';
const STREAM_HOST = process.env.PORTAL_STREAM_HOST || 'http://redfoxx.us:80';

class TrialService {
  /**
   * @param {import('playwright').Page} page - Authenticated Playwright page
   */
  constructor(page) {
    this.page = page;
  }

  /**
   * Create a trial line and extract generated credentials.
   *
   * Portal behaviour (confirmed via live inspection 2026-10-03):
   *   1. Fill form on /create-line — generate username, select plan, click Confirm
   *   2. Portal shows a toast, then redirects to /manage-lines
   *   3. The newly created line appears as the FIRST ROW of the table
   *   4. Table columns: USER | PASSWORD | CREATED | EXPIRES | NOTES | SHARE | STATUS
   *
   * @param {object} [options]
   * @param {string} [options.duration='24h'] - '24h','12h','6h','3h','1h'
   * @param {string} [options.notes='']
   * @returns {{ success: boolean, data?: object, error?: string }}
   */
  async create24HourTrial({ duration = '24h', notes = '' } = {}) {
    try {
      // ── Step 1: Navigate to Create Line ──────────────────────────────
      logger.info('Navigating to Create Line page...');
      await this.page.goto(CREATE_LINE_URL, { waitUntil: 'networkidle', timeout: 30000 });
      await this.page.waitForSelector('button:has-text("Generate")', { timeout: 15000 });
      logger.info('Create Line page loaded.');

      // ── Step 2: Generate username ─────────────────────────────────────
      logger.info('Generating username...');
      await this.page.click('button:has-text("Generate")');
      await this.page.waitForTimeout(800);
      const generatedUsername = await this.page
        .$eval('input[name="username"]', el => el.value)
        .catch(() => '');
      logger.info(`Username generated: ${generatedUsername || '(auto)'}`);

      // ── Step 3: Select subscription plan ─────────────────────────────
      const planValue = selectors.createLine.trialPlans[duration];
      if (!planValue) throw new Error(`Unknown trial duration: ${duration}`);
      logger.info(`Selecting trial plan: ${duration} (option value=${planValue})`);
      await this.page.selectOption('select', { value: planValue });
      await this.page.waitForTimeout(400);

      // ── Step 4: Select ALL bouquets (Live Channels + Movies + Series) ───
      // Confirmed via live diagnostic: 3 "Select All" buttons, 226 checkboxes
      // all unchecked by default — must click each "Select All" to assign channels.
      logger.info('Selecting all bouquets (Live Channels, Movies, Series)...');
      await this.page.waitForTimeout(600); // let bouquet list render after plan change

      const selectAllBtns = await this.page.$$('button:has-text("Select All")');
      logger.info(`Found ${selectAllBtns.length} "Select All" button(s).`);
      for (let i = 0; i < selectAllBtns.length; i++) {
        await selectAllBtns[i].click();
        await this.page.waitForTimeout(400); // brief pause between each section
        logger.info(`  → Clicked "Select All" [${i + 1}/${selectAllBtns.length}]`);
      }

      // ── Step 5: Add optional notes ────────────────────────────────────
      if (notes) {
        // Notes textarea is after the label "NOTES"
        const notesInput = this.page.locator(
          'label:has-text("NOTES") ~ * textarea, label:has-text("NOTES") ~ * input'
        ).first();
        if (await notesInput.isVisible().catch(() => false)) {
          await notesInput.fill(notes);
        }
      }

      // ── Step 6: Click Confirm ─────────────────────────────────────────
      logger.info('Submitting trial creation...');
      await this.page.click('button:has-text("Confirm")');

      // ── Step 7: Wait for "Line created" modal OR redirect to manage-lines ─
      logger.info('Waiting for confirmation modal or Manage Lines redirect...');
      await Promise.race([
        this.page.waitForSelector('text="Line created"', { timeout: 20000 }),
        this.page.waitForURL('**/manage-lines**', { timeout: 20000 }),
      ]).catch(() => {});

      const modalVisible = await this.page.locator('text="Line created"').isVisible().catch(() => false);

      let credentials = null;
      if (modalVisible) {
        logger.info('Confirmation modal detected. Extracting credentials from modal...');
        credentials = await this._extractFromModal(generatedUsername);
      }

      if (!credentials || !credentials.username || !credentials.password) {
        logger.info('Modal incomplete or not present; falling back to Manage Lines table...');
        const goToLinesBtn = this.page.locator('button:has-text("Go to lines")');
        if (await goToLinesBtn.isVisible().catch(() => false)) {
          await goToLinesBtn.click();
          await this.page.waitForURL('**/manage-lines**', { timeout: 15000 }).catch(() => {});
        } else if (!this.page.url().includes('manage-lines')) {
          await this.page.goto(MANAGE_LINES_URL, { waitUntil: 'networkidle', timeout: 30000 });
        }
        await this.page.waitForTimeout(1500);
        credentials = await this._extractFromTable(generatedUsername);
      }

      if (!credentials || !credentials.username || !credentials.password) {
        throw new Error('Trial submitted but credentials could not be extracted.');
      }

      logger.info(`✅ Trial created: username=${credentials.username}`);
      return { success: true, data: credentials };

    } catch (error) {
      logger.error(`Trial creation failed: ${error.message}`);
      await this.page
        .screenshot({ path: 'logs/trial_error.png', fullPage: false })
        .catch(() => { });
      return { success: false, error: error.message };
    }
  }

  /**
   * Extract credentials directly from the "Line created" confirmation modal.
   * Modal displays labeled text/input blocks: Host, Username, Password, M3U playlist, VPN playlist.
   */
  async _extractFromModal(generatedUsername) {
    await this.page.waitForTimeout(500);

    const extracted = await this.page.evaluate((fallbackUser) => {
      // Locate the "Line created" modal container even if role="dialog" is absent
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

      // Check inputs first if any
      const inputValues = Array.from(container.querySelectorAll('input'))
        .map(i => (i.value || '').trim())
        .filter(Boolean);

      // Parse visible lines inside modal: "Label" followed by "Value"
      const lines = (container.innerText || '')
        .split(/\r?\n/)
        .map(s => s.trim())
        .filter(Boolean);

      const valueAfterLabel = (label) => {
        const idx = lines.findIndex(l => l.toLowerCase() === label.toLowerCase());
        if (idx !== -1 && idx + 1 < lines.length) {
          return lines[idx + 1];
        }
        return '';
      };

      const host = valueAfterLabel('Host') || inputValues.find(v => /^https?:\/\/[^/]+$/i.test(v)) || '';
      const username = valueAfterLabel('Username') || fallbackUser || '';
      const password = valueAfterLabel('Password') || '';
      const rawM3U = valueAfterLabel('M3U playlist') || '';
      const fullM3U =
        (!rawM3U.includes('...') && rawM3U.includes('get.php')) ? rawM3U :
        (inputValues.find(v => v.includes('get.php') && !v.includes('...')) || '');

      return { host, username, password, fullM3U, lineCount: lines.length, inputCount: inputValues.length };
    }, generatedUsername);

    logger.info(
      `Modal extracted (lines=${extracted.lineCount}, inputs=${extracted.inputCount}): ` +
      `username=${extracted.username}, hasPassword=${!!extracted.password}, hasFullM3U=${!!extracted.fullM3U}`
    );

    const now = new Date();
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    return {
      username: extracted.username,
      password: extracted.password,
      m3uLink: extracted.fullM3U || this._buildM3ULink(extracted.username, extracted.password),
      createdDate: now.toISOString().slice(0, 10),
      expiresDate: expires.toISOString().slice(0, 10),
      extractedAt: now.toISOString(),
    };
  }

  /**
   * Extract credentials from the Manage Lines table.
   *
   * Confirmed column layout (2026-10-03 live inspection):
   *   [0] username + line ID (e.g. "4e87ab49e\n#1658808")
   *   [1] password           (e.g. "12d6ff2d7")
   *   [2] created date
   *   [3] expires date
   *   [4] notes
   *   [5] share button
   *   [6] reseller
   *   [7] status badges
   *
   * Strategy: search for the generated username so it appears as the first row,
   * then read columns 0 and 1.
   */
  async _extractFromTable(generatedUsername) {
    // Wait for table to render
    await this.page.waitForSelector('table tbody tr', { timeout: 10000 });

    // Search for the generated username to ensure it's the first row
    if (generatedUsername) {
      const searchBox = await this.page.$('input[placeholder="Username or ID..."]');
      if (searchBox) {
        await searchBox.fill(generatedUsername);
        await this.page.waitForTimeout(1200); // debounce
        logger.info(`Searched for "${generatedUsername}" in Manage Lines.`);
      }
    }

    // Read all cells from the first row
    const cells = await this.page.$$eval('table tbody tr:first-child td', tds =>
      tds.map(td => td.innerText.trim())
    );

    logger.info(`First row cells: ${JSON.stringify(cells.slice(0, 8))}`);

    // Column [0]: strip line ID suffix (e.g. "4e87ab49e\n#1658808" → "4e87ab49e")
    const rawUsername = cells[0] || generatedUsername || '';
    const username = rawUsername.split('\n')[0].trim();
    const password = cells[1] || '';

    return {
      username,
      password,
      m3uLink: this._buildM3ULink(username, password),
      createdDate: cells[2] || '',
      expiresDate: cells[3] || '',
      extractedAt: new Date().toISOString(),
    };
  }

  _buildM3ULink(username, password) {
    if (!username || !password) return null;
    return `${STREAM_HOST}/get.php?username=${username}&password=${password}&type=m3u_plus&output=ts`;
  }
}

module.exports = TrialService;
