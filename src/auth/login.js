const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

const logger = require('../utils/logger');
const selectors = require('../panels/panel1/selectors');

// Ensure logs directory exists
const logsDir = path.resolve(__dirname, '../../logs');
if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });

class AuthModule {
  constructor(config) {
    this.config = {
      loginUrl: process.env.PORTAL_URL || config.PORTAL_URL,
      dashboardUrl: process.env.PORTAL_DASHBOARD_URL || config.PORTAL_DASHBOARD_URL,
      username: process.env.PORTAL_USERNAME || config.PORTAL_USERNAME,
      password: process.env.PORTAL_PASSWORD || config.PORTAL_PASSWORD,
    };
    this.browser = null;
    this.context = null;
    this.page = null;
  }

  async login() {
    try {
      logger.info('Launching browser...');
      this.browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
      });
      this.context = await this.browser.newContext({
        // Persist session cookies in case of re-use
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      });
      this.page = await this.context.newPage();

      logger.info(`Navigating to login page: ${this.config.loginUrl}`);
      await this.page.goto(this.config.loginUrl, { waitUntil: 'networkidle', timeout: 30000 });

      // Wait for the username field to be visible (React renders it after JS executes)
      logger.info('Waiting for login form to load...');
      await this.page.waitForSelector(selectors.login.username, { timeout: 15000 });

      logger.info('Filling credentials...');
      await this.page.fill(selectors.login.username, this.config.username);
      await this.page.fill(selectors.login.password, this.config.password);

      logger.info('Submitting login form...');
      await Promise.all([
        this.page.waitForNavigation({ waitUntil: 'networkidle', timeout: 30000 }),
        this.page.click(selectors.login.submitButton),
      ]);

      // Detect login failure: still on login page or error message
      const currentUrl = this.page.url();
      if (currentUrl.includes('/login')) {
        const errorEl = await this.page.$(selectors.login.errorMessage);
        const errorText = errorEl ? await errorEl.innerText() : 'Unknown login error';
        throw new Error(`Login failed: ${errorText}`);
      }

      const isAuthenticated = await this.verifySession();
      if (!isAuthenticated) {
        throw new Error('Authentication could not be verified after login redirect.');
      }

      logger.info(`Login successful. Dashboard loaded at: ${this.page.url()}`);
      return {
        success: true,
        context: this.context,
        page: this.page,
      };

    } catch (error) {
      logger.error(`Login failed: ${error.message}`);
      if (this.page) {
        const screenshotPath = path.join(logsDir, 'login_error.png');
        await this.page.screenshot({ path: screenshotPath }).catch(() => { });
        logger.info(`Diagnostic screenshot saved: ${screenshotPath}`);
      }
      await this.close();
      return {
        success: false,
        error: error.message,
      };
    }
  }

  async verifySession() {
    try {
      const url = this.page.url();
      if (url.includes(selectors.dashboard.urlPattern)) {
        logger.info('Session verified via URL pattern.');
        return true;
      }
      // Also try waiting for sidebar
      await this.page.waitForSelector(selectors.dashboard.sidebar, { timeout: 8000 });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Check if the session is still alive; re-login if needed.
   */
  async ensureSession() {
    if (!this.page) return await this.login();
    const url = this.page.url();
    if (url.includes('/login')) {
      logger.warn('Session expired. Re-authenticating...');
      return await this.login();
    }
    return { success: true, context: this.context, page: this.page };
  }

  async close() {
    if (this.browser) {
      await this.browser.close().catch(() => { });
      this.browser = null;
      this.context = null;
      this.page = null;
    }
  }
}

module.exports = AuthModule;
