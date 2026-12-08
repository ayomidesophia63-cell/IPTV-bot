const CmsPanelDriver = require('./cmsDriver');
const PythonPanelDriver = require('./panel2/pythonDriver');

/**
 * Unified Panel Factory — dispatches trial creation to the right panel driver
 * based on tenant configuration ('redfoxx' | 'python' | 'amigo8k').
 */
class PanelFactory {
  static createDriver(tenant) {
    const panelType = (tenant.panel_type || tenant.panelType || 'redfoxx').toLowerCase();

    switch (panelType) {
      case 'redfoxx':
      case 'amigo8k':
        return new CmsPanelDriver({
          panelType,
          baseUrl: tenant.panel_url || tenant.panelUrl || (panelType === 'amigo8k' ? 'https://cms.amigo8k.org' : 'https://cms.redfoxx.me'),
          username: tenant.panel_username || tenant.panelUsername,
          password: tenant.panel_password || tenant.panelPassword,
          streamHost: tenant.stream_host || tenant.streamHost || '',
          trialPlanId: tenant.trial_plan_id || tenant.trialPlanId || '',
        });

      case 'python':
        return new PythonPanelDriver({
          baseUrl: tenant.panel_url || tenant.panelUrl || 'https://prnvq-xitz13p5ku.crazyupso.com',
          username: tenant.panel_username || tenant.panelUsername,
          password: tenant.panel_password || tenant.panelPassword,
          streamHost: tenant.stream_host || tenant.streamHost || 'http://leymatv.xyz',
          trialPlanId: tenant.trial_plan_id || tenant.trialPlanId || '996',
        });

      default:
        throw new Error(`Unsupported panel_type: ${panelType}`);
    }
  }

  static async createTrial(tenant, options = {}) {
    const driver = PanelFactory.createDriver(tenant);
    return await driver.createTrial(options);
  }

  static async searchCustomer(tenant, username) {
    const driver = PanelFactory.createDriver(tenant);
    if (typeof driver.searchCustomer !== 'function') {
      return { success: false, error: `Search not implemented for ${tenant.panel_type}` };
    }
    return await driver.searchCustomer(username);
  }
}

module.exports = PanelFactory;
