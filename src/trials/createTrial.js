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

      // ── Step 7: Wait for redirect to manage-lines ─────────────────────
      // Portal redirects to /manage-lines after successful creation
      logger.info('Waiting for redirect to Manage Lines...');
      try {
        await this.page.waitForURL('**/manage-lines**', { timeout: 15000 });
      } catch {
        // Might already be there, or URL might not match exactly
        const url = this.page.url();
        if (!url.includes('manage-lines') && !url.includes('dashboard')) {
          throw new Error(`Unexpected URL after confirmation: ${url}`);
        }
      }
      logger.info(`Redirected to: ${this.page.url()}`);

      // Give the table a moment to fully render
      await this.page.waitForTimeout(1500);

      // ── Step 8: Search for the new username, then read its row ────────
      logger.info('Extracting credentials from table...');
      const credentials = await this._extractFromTable(generatedUsername);

      if (!credentials || !credentials.username) {
        throw new Error('Redirect succeeded but credentials could not be read from the table.');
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
