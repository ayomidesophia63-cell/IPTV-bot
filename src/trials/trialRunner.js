const PanelFactory = require('../panels/panelFactory');
const ResponseHandler = require('../responses/responseHandler');
const logger = require('../utils/logger');

class TrialRunner {
  /**
   * Execute complete trial creation process for any configured tenant/panel.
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
        tenant: activeTenant,
        formattedMessage,
      };
    } catch (err) {
      logger.error(`TrialRunner error: ${err.message}`);
      return {
        success: false,
        error: err.message,
        tenant: activeTenant,
        formattedMessage: lang === 'fr'
          ? `❌ Désolé, une erreur est survenue lors de la création de votre essai. Veuillez réessayer ou contacter le support.`
          : `❌ Sorry, we encountered an error while creating your trial. Please try again or contact support.`,
      };
    }
  }

  /**
   * Try creating a trial across an ordered list of tenants (e.g. Python -> Redfoxx -> Amigo8k),
   * automatically failing over to the next panel if the primary panel errors out.
   */
  static async runWithFallback({ tenants = [], duration = '24h', notes = '', lang = 'fr' } = {}) {
    if (!tenants || tenants.length === 0) {
      return await TrialRunner.run({ duration, notes, lang });
    }

    let lastResult = null;
    for (let i = 0; i < tenants.length; i++) {
      const candidate = tenants[i];
      logger.info(`[Fallback ${i + 1}/${tenants.length}] Attempting trial on ${candidate.slug || candidate.panel_type}...`);
      const res = await TrialRunner.run({ tenant: candidate, duration, notes, lang });
      if (res.success) {
        return res;
      }
      lastResult = res;
      logger.warn(`[Fallback] ${candidate.slug || candidate.panel_type} failed (${res.error}). Trying next panel...`);
    }

    return lastResult;
  }
}

module.exports = TrialRunner;
