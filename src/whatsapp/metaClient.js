const logger = require('../utils/logger');

class MetaWhatsAppClient {
  constructor() {
    this.token = process.env.META_ACCESS_TOKEN;
    this.phoneId = process.env.META_PHONE_NUMBER_ID;
    this.baseUrl = `https://graph.facebook.com/v22.0/${this.phoneId}`;
  }

  /**
   * Send a text message to a customer
   * @param {string} to - Recipient phone number in international format (e.g. "22774353586")
   * @param {string} text - Message content
   */
  async sendTextMessage(to, text, { phoneId, token } = {}) {
    const cleanTo = to.replace(/\D/g, '');
    const activePhoneId = phoneId || this.phoneId;
    const activeToken = token || this.token;
    const url = `https://graph.facebook.com/v22.0/${activePhoneId}/messages`;
    try {
      logger.info(`Sending WhatsApp message to ${cleanTo} (phoneId=${activePhoneId})...`);
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${activeToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: cleanTo,
          type: 'text',
          text: {
            preview_url: false,
            body: text
          }
        })
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(JSON.stringify(data));
      }

      logger.info(`WhatsApp message sent successfully: ${data.messages?.[0]?.id}`);
      return data;
    } catch (error) {
      logger.error(`Failed to send WhatsApp message: ${error.message}`);
      throw error;
    }
  }

  /**
   * Mark an incoming message as read
   * @param {string} messageId
   */
  async markAsRead(messageId, { phoneId, token } = {}) {
    const activePhoneId = phoneId || this.phoneId;
    const activeToken = token || this.token;
    try {
      await fetch(`https://graph.facebook.com/v22.0/${activePhoneId}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${activeToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          status: 'read',
          message_id: messageId
        })
      });
    } catch (err) {
      // Non-critical
    }
  }
}

module.exports = new MetaWhatsAppClient();
