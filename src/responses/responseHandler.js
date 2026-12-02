/**
 * Response Handler
 * Converts automation results into customer-facing messages.
 * Communication channel is intentionally NOT specified here — 
 * plug in WhatsApp / Telegram / Web / API at the provider layer.
 */
class ResponseHandler {
  /**
   * @param {{ success: boolean, data?: object, error?: string }} result
   * @param {string} intent
   * @returns {string}
   */
  static generateResponse(result, intent) {
    if (!result.success) {
      return ResponseHandler._errorResponse(intent, result.error);
    }

    switch (intent) {
      case 'new_trial':
        return ResponseHandler._trialResponse(result.data);
      case 'quick_m3u':
        return ResponseHandler._m3uResponse(result.data);
      case 'quick_mac':
        return ResponseHandler._magResponse(result.data);
      default:
        return `✅ Request completed successfully.\n\n${JSON.stringify(result.data, null, 2)}`;
    }
  }

  static _trialResponse(data) {
    if (!data) return '⚠️ Trial created but credentials could not be retrieved.';
    return [
      `🎉 *Your 24-Hour Free Trial is Ready!*`,
      ``,
      `📺 *Username:* \`${data.username || 'N/A'}\``,
      `🔑 *Password:* \`${data.password || 'N/A'}\``,
      ``,
      `📡 *M3U Playlist Link:*`,
      `${data.m3uLink || 'N/A'}`,
      ``,
      `⏰ This trial lasts *24 hours*. Enjoy!`,
      `💬 Contact us to upgrade to a full subscription.`,
    ].join('\n');
  }

  static _m3uResponse(data) {
    if (!data) return '⚠️ M3U link could not be retrieved.';
    return [
      `📡 *Your M3U Link:*`,
      ``,
      `👤 *Username:* \`${data.username || 'N/A'}\``,
      `🔗 *Link:* ${data.m3uLink || 'N/A'}`,
    ].join('\n');
  }

  static _magResponse(data) {
    if (!data) return '⚠️ MAG device info could not be retrieved.';
    return [
      `📺 *MAG Device Info:*`,
      ``,
      `${data.raw || JSON.stringify(data, null, 2)}`,
    ].join('\n');
  }

  static _errorResponse(intent, error) {
    const intentLabel = {
      new_trial: 'trial creation',
      quick_m3u: 'M3U retrieval',
      quick_mac: 'MAG lookup',
    }[intent] || 'request';

    return [
      `❌ Sorry, there was a problem with your ${intentLabel}.`,
      ``,
      `Please try again or contact support if this continues.`,
    ].join('\n');
  }
}

module.exports = ResponseHandler;
