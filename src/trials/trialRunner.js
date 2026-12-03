const AuthModule = require('../auth/login');
const TrialService = require('./createTrial');
const ResponseHandler = require('../responses/responseHandler');
const logger = require('../utils/logger');

class TrialRunner {
  /**
   * Execute complete trial creation process
   * @param {object} [options]
   * @param {string} [options.duration='24h']
   * @param {string} [options.notes='']
   * @returns {Promise<{ success: boolean, data?: object, formattedMessage: string, error?: string }>}
   */
  static async run({ duration = '24h', notes = '', lang = 'fr' } = {}) {
    const auth = new AuthModule({ headless: true });
    try {
      logger.info('Starting automated trial generation...');
      const authResult = await auth.login();
      if (!authResult.success) {
        throw new Error(`Portal login failed: ${authResult.error}`);
      }

      const trialService = new TrialService(authResult.page);
      const trialResult = await trialService.create24HourTrial({ duration, notes });
      const formattedMessage = ResponseHandler.generateResponse(trialResult, 'new_trial', lang);

      await auth.close();
      return {
        ...trialResult,
        formattedMessage
      };
    } catch (err) {
      logger.error(`TrialRunner error: ${err.message}`);
      await auth.close().catch(() => {});
      return {
        success: false,
        error: err.message,
        formattedMessage: lang === 'fr'
          ? `❌ Désolé, une erreur est survenue lors de la création de votre essai. Veuillez réessayer ou contacter le support.`
          : `❌ Sorry, we encountered an error while creating your trial. Please try again or contact support.`
      };
    }
  }
}

module.exports = TrialRunner;

