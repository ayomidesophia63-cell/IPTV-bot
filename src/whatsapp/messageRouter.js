/**
 * WhatsApp Message Router
 * Distinguishes greetings and customer enquiries from explicit trial requests
 * so trials are only generated when the customer actually asks for one.
 */

const FRENCH_HINTS = [
  'bonjour', 'salut', 'bonsoir', 'coucou', 'français', 'francais',
  'parles', 'parlez', 'essai', 'chaîne', 'chaine', 'chaînes', 'chaines',
  'prix', 'combien', 'gratuit', 'merci', 'comment', 'je veux', 'avez-vous',
  'abonnement', 'fonctionne', 'ça va', 'ca va'
];

function detectLanguage(text) {
  const lower = text.toLowerCase();
  return FRENCH_HINTS.some(word => lower.includes(word)) ? 'fr' : 'en';
}

function classifyMessage(text, messageType = 'text') {
  if (messageType !== 'text') {
    return { action: 'non_text', lang: 'en' };
  }

  const clean = (text || '').trim();
  const lower = clean.toLowerCase();
  const lang = detectLanguage(clean);

  // 1. Language / French support question
  if (/(parles?|parlez|speak).*(français|francais|french|english|anglais)|(français|francais)\s*\?$/i.test(lower)) {
    return { action: 'enquiry_language', lang: lower.includes('franç') || lower.includes('francais') || lower.includes('parle') ? 'fr' : lang };
  }

  // 2. Pricing / cost / "is it free" enquiries (must NOT trigger trial creation)
  if (/(how much|price|pricing|cost|subscription|plan|upgrade|pay|combien|prix|tarif|abonnement|payant|is (it|the trial) free|c'est gratuit)/i.test(lower)) {
    return { action: 'enquiry_pricing', lang };
  }

  // 3. Duration / how-it-works questions (must NOT trigger trial creation)
  if (/(how long|duration|how does it work|what is|combien de temps|durée|duree|comment ça marche|comment ca marche)/i.test(lower)) {
    return { action: 'enquiry_info', lang };
  }

  // 4. Channel / content enquiries
  if (/(channel|channels|movies|series|sports?|vod|content|chaîne|chaine|chaînes|chaines|films?|série|serie)/i.test(lower)) {
    return { action: 'enquiry_channels', lang };
  }

  // 5. Device / app / setup enquiries
  if (/(device|smart tv|samsung|lg|android|iphone|ios|firestick|fire stick|tivimate|smarters|vlc|install|setup|appareil|télé|tele|installer)/i.test(lower)) {
    return { action: 'enquiry_devices', lang };
  }

  // 6. Explicit trial requests (standalone word or clear request phrase)
  const isStandaloneCommand = /^(trial|free trial|test|demo|démo|essai|essai gratuit|m3u|iptv trial)[!.?\s]*$/i.test(lower);
  const isTrialRequestPhrase =
    /(want|need|get|send|give|create|start|request|can i (have|get)|could i (have|get)|like|veux|voudrais|besoin|donne|envoyer|tester|essayer).*\b(trial|test|demo|démo|essai|m3u|link|lien)\b/i.test(lower) ||
    /\b(free trial|test line|essai gratuit|24h trial|24 hour trial)\b/i.test(lower);

  if (isStandaloneCommand || isTrialRequestPhrase) {
    return { action: 'create_trial', lang };
  }

  // 7. Pure greetings (e.g. "Hello,", "Hi how are you doing", "Bonjour", "Salut")
  if (/^(hi|hello|hey|yo|hola|bonjour|salut|bonsoir|coucou|good\s*(morning|afternoon|evening)|how are you|how r u|what's up|whats up|ça va|ca va)\b/i.test(lower)) {
    return { action: 'greeting', lang };
  }

  // 8. Anything else -> polite general enquiry reply (never burn a trial)
  return { action: 'enquiry_general', lang };
}

function buildReply(action, lang) {
  const fr = lang === 'fr';

  switch (action) {
    case 'greeting':
      return fr
        ? '👋 Bonjour ! Comment puis-je vous aider aujourd\'hui ?\n\nVous pouvez me poser vos questions sur nos chaînes, tarifs ou appareils compatibles.\n\n📺 Pour recevoir un *essai gratuit de 24h*, répondez simplement : *essai* (ou *trial*).'
        : '👋 Hello! Thanks for reaching out — how can I help you today?\n\nFeel free to ask any questions about our channels, pricing, or supported devices.\n\n📺 If you\'d like an instant *free 24-hour trial*, simply reply with the word: *trial*';

    case 'enquiry_language':
      return '👋 Oui, je parle français et anglais ! Comment puis-je vous aider aujourd\'hui ?\n\nVous pouvez poser vos questions sur nos chaînes, appareils ou tarifs, ou répondre *essai* (ou *trial*) pour recevoir un test gratuit de 24h.';

    case 'enquiry_pricing':
      return fr
        ? '💬 L\'essai de *24 heures est 100% gratuit* afin que vous puissiez tester la qualité d\'abord.\n\nPour les tarifs des abonnements complets (1 mois, 3 mois, 6 mois, 12 mois), dites-nous la durée souhaitée et un conseiller vous répondra ici.\n\n📺 Pour lancer votre test gratuit maintenant, répondez : *essai*'
        : '💬 Our *24-hour trial is 100% free* so you can test the quality first!\n\nFor full subscription pricing (1, 3, 6, or 12 months), let us know which plan you\'re interested in and our team will assist you right here.\n\n📺 Want to test it first? Reply *trial* anytime.';

    case 'enquiry_info':
      return fr
        ? 'ℹ️ Notre essai gratuit dure *24 heures* et vous donne accès à plus de *200 bouquets* (chaînes TV en direct, films et séries).\n\n📺 Répondez *essai* quand vous êtes prêt à recevoir vos identifiants !'
        : 'ℹ️ Our free trial lasts *24 hours* and includes access to *200+ packages* (Live TV channels, Movies, and Series).\n\n📺 Reply *trial* whenever you\'re ready to receive your login details!';

    case 'enquiry_channels':
      return fr
        ? '📺 Notre service inclut plus de *200 bouquets* : chaînes TV en direct (France, Afrique, Europe, USA, Sport), ainsi qu\'un large catalogue de Films et Séries (VOD).\n\nRépondez *essai* pour recevoir un test gratuit de 24h !'
        : '📺 Our service includes *200+ packages*: Live TV channels (Sports, US, UK, France, Africa, International) plus a huge library of Movies and Series (VOD).\n\nReply *trial* anytime to get a free 24-hour test!';

    case 'enquiry_devices':
      return fr
        ? '📱 Compatible avec *Smart TV (Samsung/LG), Android TV, Firestick, téléphone Android, iPhone/iPad et PC/Mac* via des applications comme IPTV Smarters, TiviMate ou VLC.\n\nRépondez *essai* pour recevoir votre lien M3U gratuit de 24h !'
        : '📱 Works on *Smart TVs (Samsung/LG), Android TV, Firestick, Android, iPhone/iPad, and PC/Mac* using apps like IPTV Smarters, TiviMate, or VLC.\n\nReply *trial* whenever you\'d like your free 24-hour M3U link!';

    case 'non_text':
      return '👋 Thanks for your message! Please type your question, or reply with the word *trial* (or *essai*) if you\'d like an instant free 24-hour IPTV trial.';

    case 'enquiry_general':
    default:
      return fr
        ? '👋 Merci pour votre message ! Un membre de notre équipe va vous répondre pour toute demande spécifique.\n\nEn attendant, si vous souhaitez un *essai gratuit de 24h*, répondez simplement : *essai*'
        : '👋 Thanks for your message! A team member will follow up if you need anything specific.\n\nIn the meantime, you can ask about channels, pricing, or devices — or reply *trial* for an instant free 24-hour test.';
  }
}

module.exports = {
  classifyMessage,
  buildReply,
  detectLanguage,
};
