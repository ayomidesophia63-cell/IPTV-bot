const PanelFactory = require('../panels/panelFactory');
const ResponseHandler = require('../responses/responseHandler');
const logger = require('../utils/logger');

class TrialRunner {
  /**
   * Execute complete trial creation process for any configured tenant/panel.
   * @param {object} [options]
   * @param {object} [options.tenant] - Tenant config from DB (falls back to .env Redfoxx if omitted)
   * @param {string} [options.duration='24h']
   * @param {string} [options.notes='']
   * @param {string} [options.lang='fr']
   * @returns {Promise<{ success: boolean, data?: object, formattedMessage: string, error?: string }>}
   */
  static async run({ tenant = null, duration = '24h', notes = '', lang = 'fr' } = {}) {
    const activeTenant = tenant || {
      panel_type: 'redfoxx',
      panel_url: process.env.PORTAL_URL ? process.env.PORTAL_URL.replace(/\/en\/login.*$/, '') : 'https://cms.redfoxx.me',
      panel_username: process.env.PORTAL_USERNAME,
      panel_password: process.env.PORTAL_PASSWORD,
      stream_host: process.env.PORTAL_STREAM_HOST || 'http://redfoxx.us:80',
    };

    try {
      logger.info(`Starting automated trial generation (panel=${activeTenant.panel_type})...`);
      const trialResult = await PanelFactory.createTrial(activeTenant, { duration, notes });
      const formattedMessage = ResponseHandler.generateResponse(trialResult, 'new_trial', lang);

      return {
        ...trialResult,
        formattedMessage,
      };
    } catch (err) {
      logger.error(`TrialRunner error: ${err.message}`);
      return {
        success: false,
        error: err.message,
        formattedMessage: lang === 'fr'
          ? `❌ Désolé, une erreur est survenue lors de la création de votre essai. Veuillez réessayer ou contacter le support.`
          : `❌ Sorry, we encountered an error while creating your trial. Please try again or contact support.`,
      };
    }
  }
}

module.exports = TrialRunner;
