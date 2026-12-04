/**
 * WhatsApp Message Router
 * French-first bilingual (French & English) intent router.
 * - Greets & answers enquiries without creating trials.
 * - Asks the customer which IPTV panel they want (Redfoxx, Python, or Amigo8k)
 *   before generating a trial, preventing confusion across the 3 panels.
 */

const FRENCH_WORDS_RE = /\b(bonjour|salut|bonsoir|coucou|français|francais|essai|essayer|tester|cha[îi]nes?|prix|combien|gratuit|merci|comment|veux|voudrais|besoin|avez|parles?|parlez|oui|abonnement|fonctionne|marche|lien|télé|tele|appareil|installer|durée|duree|avec|pour|svp|s'il|ça va|ca va|démo)\b/i;

const ENGLISH_WORDS_RE = /\b(hello|hi|hey|english|anglais|how are|what|which|how much|how long|cost|price|pricing|channels|movies|series|devices|speak|want|need|give me|send me|can i|could i|please|thanks|thank you|free|works|does it|do you|is it|is the|good morning|good afternoon|good evening|setup|install)\b/i;

function detectLanguage(text, previousLang = 'fr') {
  const clean = (text || '').trim();
  if (!clean) return previousLang || 'fr';
  if (FRENCH_WORDS_RE.test(clean)) return 'fr';
  if (ENGLISH_WORDS_RE.test(clean)) return 'en';
  return previousLang || 'fr';
}

function detectRequestedPanel(text, awaitingChoice = false) {
  const lower = (text || '').trim().toLowerCase();
  if (!lower) return null;

  if (/\b(red\s*fox+|redfoxx)\b/i.test(lower)) return 'leyma-redfoxx';
  if (/\bpython\b/i.test(lower)) return 'leyma-python';
  if (/\b(amigo\s*8k|amigo8k|amigo)\b/i.test(lower)) return 'leyma-amigo8k';

  if (awaitingChoice) {
    if (/^(1|un|one)[.)\s]*$/i.test(lower)) return 'leyma-redfoxx';
    if (/^(2|deux|two)[.)\s]*$/i.test(lower)) return 'leyma-python';
    if (/^(3|trois|three)[.)\s]*$/i.test(lower)) return 'leyma-amigo8k';
  }

  return null;
}

function classifyMessage(text, messageType = 'text', previousLang = 'fr', awaitingChoice = false) {
  const lang = detectLanguage(text, previousLang);

  if (messageType !== 'text') {
    return { action: 'non_text', lang, tenantSlug: null };
  }

  const clean = (text || '').trim();
  const lower = clean.toLowerCase();
  const requestedPanel = detectRequestedPanel(clean, awaitingChoice);

  // If customer is replying with a panel choice (or directly naming a panel with a trial intent)
  if (awaitingChoice && requestedPanel) {
    return { action: 'create_trial', lang, tenantSlug: requestedPanel };
  }

  // 1. Language preference / "do you speak French/English" enquiries
  if (/(parles?|parlez|speak).*(français|francais|french|english|anglais)|(français|francais|english)\s*\?$/i.test(lower)) {
    return { action: 'enquiry_language', lang, tenantSlug: null };
  }

  // 2. Pricing / cost / "is it free" enquiries
  if (/(how much|price|pricing|cost|subscription|plan|upgrade|pay|combien|prix|tarif|abonnement|payant|is (it|the trial) free|c'est gratuit)/i.test(lower)) {
    return { action: 'enquiry_pricing', lang, tenantSlug: null };
  }

  // 3. Duration / how-it-works questions
  if (/(how long|duration|how does it work|what is|combien de temps|durée|duree|comment ça marche|comment ca marche)/i.test(lower)) {
    return { action: 'enquiry_info', lang, tenantSlug: null };
  }

  // 4. Channel / content enquiries
  if (/(channel|channels|movies|series|sports?|vod|content|chaîne|chaine|chaînes|chaines|films?|série|serie)/i.test(lower)) {
    return { action: 'enquiry_channels', lang, tenantSlug: null };
  }

  // 5. Device / app / setup enquiries
  if (/(device|smart tv|samsung|lg|android|iphone|ios|firestick|fire stick|tivimate|smarters|vlc|install|setup|appareil|télé|tele|installer)/i.test(lower)) {
    return { action: 'enquiry_devices', lang, tenantSlug: null };
  }

  // 6. Explicit trial requests
  const isStandaloneCommand = /^(trial|free trial|test|demo|démo|essai|essai gratuit|m3u|iptv trial)[!.?\s]*$/i.test(lower);
  const isTrialRequestPhrase =
    /(want|need|get|send|give|create|start|request|can i (have|get)|could i (have|get)|like|veux|voudrais|besoin|donne|envoyer|tester|essayer).*\b(trial|test|demo|démo|essai|m3u|link|lien)\b/i.test(lower) ||
    /\b(free trial|test line|essai gratuit|24h trial|24 hour trial)\b/i.test(lower);

  if (isStandaloneCommand || isTrialRequestPhrase || requestedPanel) {
    if (requestedPanel) {
      return { action: 'create_trial', lang, tenantSlug: requestedPanel };
    }
    return { action: 'ask_panel', lang, tenantSlug: null };
  }

  // 7. Pure greetings
  if (/^(hi|hello|hey|yo|hola|bonjour|salut|bonsoir|coucou|good\s*(morning|afternoon|evening)|how are you|how r u|what's up|whats up|ça va|ca va)\b/i.test(lower)) {
    return { action: 'greeting', lang, tenantSlug: null };
  }

  // 8. General enquiry
  return { action: 'enquiry_general', lang, tenantSlug: null };
}

function buildReply(action, lang = 'fr') {
  const fr = lang !== 'en';

  switch (action) {
    case 'ask_panel':
      return fr
        ? '📺 Quel serveur IPTV souhaitez-vous pour votre *essai gratuit* ?\n\nRépondez simplement avec le numéro ou le nom :\n1️⃣ *Redfoxx*\n2️⃣ *Python*\n3️⃣ *Amigo8k*'
        : '📺 Which IPTV service would you like for your *free trial*?\n\nPlease reply with the number or name:\n1️⃣ *Redfoxx*\n2️⃣ *Python*\n3️⃣ *Amigo8k*';

    case 'greeting':
      return fr
        ? '👋 Bonjour ! Bienvenue sur notre service IPTV. Comment puis-je vous aider aujourd\'hui ?\n\nVous pouvez me poser vos questions sur nos chaînes, appareils compatibles ou tarifs.\n\n📺 Pour recevoir un *essai gratuit*, répondez simplement : *essai* (ou *trial*).\n_(For English, just write to us in English.)_'
        : '👋 Hello! Thanks for reaching out — how can I help you today?\n\nFeel free to ask any questions about our channels, pricing, or supported devices.\n\n📺 If you\'d like an instant *free trial*, simply reply with the word: *trial*';

    case 'enquiry_language':
      return fr
        ? '👋 Oui ! Notre service fonctionne en *français* (langue principale) et en *anglais*. Comment puis-je vous aider aujourd\'hui ?\n\nPosez vos questions sur les chaînes, appareils ou tarifs — ou répondez *essai* pour obtenir un test gratuit.'
        : '👋 Yes! We speak both *French* and *English*. How can I help you today?\n\nFeel free to ask about channels, devices, or pricing — or reply *trial* for a free test!';

    case 'enquiry_pricing':
      return fr
        ? '💬 Notre essai est *100% gratuit* afin que vous puissiez tester la qualité d\'abord.\n\nPour les tarifs des abonnements complets (1 mois, 3 mois, 6 mois, 12 mois), indiquez-nous la durée souhaitée et un conseiller vous répondra ici.\n\n📺 Pour lancer votre test gratuit maintenant, répondez : *essai*'
        : '💬 Our trial is *100% free* so you can test the quality first!\n\nFor full subscription pricing (1, 3, 6, or 12 months), let us know which plan you\'re interested in and our team will assist you right here.\n\n📺 Want to test it first? Reply *trial* anytime.';

    case 'enquiry_info':
      return fr
        ? 'ℹ️ Notre essai gratuit vous donne accès à nos bouquets (chaînes TV en direct, films et séries) sur le serveur de votre choix (*Redfoxx*, *Python* ou *Amigo8k*).\n\n📺 Répondez *essai* quand vous êtes prêt à choisir votre serveur !'
        : 'ℹ️ Our free trial gives you access to Live TV channels, Movies, and Series on your choice of server (*Redfoxx*, *Python*, or *Amigo8k*).\n\n📺 Reply *trial* whenever you\'re ready to pick your server!';

    case 'enquiry_channels':
      return fr
        ? '📺 Nos serveurs (*Redfoxx*, *Python*, *Amigo8k*) incluent les chaînes TV en direct (France, Afrique, Europe, USA, Sport), ainsi qu\'un large catalogue de Films et Séries (VOD).\n\nRépondez *essai* pour choisir votre serveur et recevoir un test gratuit !'
        : '📺 Our servers (*Redfoxx*, *Python*, *Amigo8k*) include Live TV channels (Sports, US, UK, France, Africa, International) plus a huge library of Movies and Series (VOD).\n\nReply *trial* anytime to pick your server and get a free test!';

    case 'enquiry_devices':
      return fr
        ? '📱 Compatible avec *Smart TV (Samsung/LG), Android TV, Firestick, téléphone Android, iPhone/iPad et PC/Mac* via des applications comme IPTV Smarters, TiviMate ou VLC.\n\nRépondez *essai* pour recevoir votre lien M3U gratuit !'
        : '📱 Works on *Smart TVs (Samsung/LG), Android TV, Firestick, Android, iPhone/iPad, and PC/Mac* using apps like IPTV Smarters, TiviMate, or VLC.\n\nReply *trial* whenever you\'d like your free M3U link!';

    case 'non_text':
      return fr
        ? '👋 Merci pour votre message ! Veuillez écrire votre question par texte, ou répondez *essai* (ou *trial*) pour choisir votre serveur et recevoir un essai gratuit.'
        : '👋 Thanks for your message! Please type your question, or reply with the word *trial* (or *essai*) to pick your server and get a free IPTV trial.';

    case 'enquiry_general':
    default:
      return fr
        ? '👋 Merci pour votre message ! Un membre de notre équipe va vous répondre pour toute demande spécifique.\n\nEn attendant, vous pouvez poser vos questions sur les chaînes, appareils ou tarifs — ou répondre *essai* pour un test gratuit.'
        : '👋 Thanks for your message! A team member will follow up if you need anything specific.\n\nIn the meantime, you can ask about channels, pricing, or devices — or reply *trial* for an instant free test.';
  }
}

module.exports = {
  classifyMessage,
  buildReply,
  detectLanguage,
  detectRequestedPanel,
};
