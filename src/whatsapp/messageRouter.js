/**
 * WhatsApp Message Router
 * French-first bilingual (French & English) intent router.
 * - Greets & answers enquiries without burning trials.
 * - Asks what TV / device the customer has before creating a trial.
 * - Defaults to Python (or configured default panel order) and supports
 *   "it doesn't work / switch server" fallback to Redfoxx / Amigo8k.
 */

const FRENCH_WORDS_RE = /\b(bonjour|salut|bonsoir|coucou|français|francais|essai|essayer|tester|cha[îi]nes?|prix|combien|gratuit|merci|comment|veux|voudrais|besoin|avez|parles?|parlez|oui|abonnement|fonctionne|marche|lien|télé|tele|appareil|installer|durée|duree|avec|pour|svp|s'il|ça va|ca va|démo|autre|serveur|téléphone|telephone|marche pas|ne marche)\b/i;

const ENGLISH_WORDS_RE = /\b(hello|hi|hey|english|anglais|how are|what|which|how much|how long|cost|price|pricing|channels|movies|series|devices|speak|want|need|give me|send me|can i|could i|please|thanks|thank you|free|works|does it|do you|is it|is the|good morning|good afternoon|good evening|setup|install|not working|doesn't work|doesnt work|switch|other server|phone)\b/i;

function detectLanguage(text, previousLang = 'fr') {
  const clean = (text || '').trim();
  if (!clean) return previousLang || 'fr';
  if (FRENCH_WORDS_RE.test(clean)) return 'fr';
  if (ENGLISH_WORDS_RE.test(clean)) return 'en';
  return previousLang || 'fr';
}

function detectRequestedPanel(text) {
  const lower = (text || '').trim().toLowerCase();
  if (!lower) return null;
  if (/\b(red\s*fox+|redfoxx|fox)\b/i.test(lower)) return 'leyma-redfoxx';
  if (/\bpython\b/i.test(lower)) return 'leyma-python';
  if (/\b(amigo\s*8k|amigo8k|amigo)\b/i.test(lower)) return 'leyma-amigo8k';
  return null;
}

function detectDevice(text, awaitingDevice = false) {
  const lower = (text || '').trim().toLowerCase();
  if (!lower) return null;

  if (/\b(samsung|lg|smart\s*tv|télé\s*connectée|tele\s*connectee|hisense|sony|tcl|tv)\b/i.test(lower)) {
    return 'smart_tv';
  }
  if (/\b(fire\s*stick|firestick|android\s*tv|android\s*box|google\s*tv|nvidia|shield|mi\s*box|box\s*tv|chromecast)\b/i.test(lower)) {
    return 'android_tv';
  }
  if (/\b(iphone|ipad|ios|android|phone|mobile|téléphone|telephone|smartphone|tablet|tablette)\b/i.test(lower)) {
    return 'mobile';
  }
  if (/\b(pc|mac|windows|laptop|computer|ordinateur|vlc)\b/i.test(lower)) {
    return 'pc';
  }

  if (awaitingDevice) {
    if (/^(1|un|one)[.)\s]*$/i.test(lower)) return 'smart_tv';
    if (/^(2|deux|two)[.)\s]*$/i.test(lower)) return 'android_tv';
    if (/^(3|trois|three)[.)\s]*$/i.test(lower)) return 'mobile';
    if (/^(4|quatre|four)[.)\s]*$/i.test(lower)) return 'pc';
  }

  return null;
}

function getDeviceTip(device, lang = 'fr') {
  const fr = lang !== 'en';
  const tips = {
    smart_tv: fr
      ? '📺 *Astuce Smart TV (Samsung/LG) :* Utilisez *IPTV Smarters* ou *IBO Player* avec votre lien M3U ou identifiants Xtream.'
      : '📺 *Smart TV Tip (Samsung/LG):* Use *IPTV Smarters* or *IBO Player* with your M3U link or Xtream login.',
    android_tv: fr
      ? '📺 *Astuce Android TV / Firestick :* Téléchargez *TiviMate* ou *IPTV Smarters Pro* et entrez votre lien M3U.'
      : '📺 *Android TV / Firestick Tip:* Install *TiviMate* or *IPTV Smarters Pro* and enter your M3U link.',
    mobile: fr
      ? '📱 *Astuce Mobile (Android/iPhone) :* Installez *IPTV Smarters Lite* ou *GSE Smart IPTV* et collez votre lien M3U.'
      : '📱 *Phone/Tablet Tip (Android/iPhone):* Install *IPTV Smarters Lite* or *GSE Smart IPTV* and paste your M3U link.',
    pc: fr
      ? '💻 *Astuce PC / Mac :* Ouvrez *VLC Media Player* → Média → Ouvrir un flux réseau → collez le lien M3U.'
      : '💻 *PC / Mac Tip:* Open *VLC Media Player* → Media → Open Network Stream → paste your M3U link.',
  };
  return tips[device] || '';
}

function classifyMessage(text, messageType = 'text', previousLang = 'fr', awaitingDevice = false) {
  const lang = detectLanguage(text, previousLang);

  if (messageType !== 'text') {
    return { action: 'non_text', lang, tenantSlug: null, device: null };
  }

  const clean = (text || '').trim();
  const lower = clean.toLowerCase();
  const requestedPanel = detectRequestedPanel(clean);
  const device = detectDevice(clean, awaitingDevice);

  // If customer is replying to "Which TV/device do you have?"
  if (awaitingDevice && device) {
    return { action: 'create_trial', lang, tenantSlug: requestedPanel, device };
  }

  // Customer says trial didn't work / asks to switch server
  if (/(doesn'?t work|not working|didn'?t work|broken|no channels|switch|other server|backup|marche pas|ne marche|fonctionne pas|autre serveur|changer|ne fonctionne)/i.test(lower)) {
    return { action: 'switch_server', lang, tenantSlug: requestedPanel, device };
  }

  // 1. Language preference / "do you speak French/English" enquiries
  if (/(parles?|parlez|speak).*(français|francais|french|english|anglais)|(français|francais|english)\s*\?$/i.test(lower)) {
    return { action: 'enquiry_language', lang, tenantSlug: null, device: null };
  }

  // 2. Pricing / cost / "is it free" enquiries
  if (/(how much|price|pricing|cost|subscription|plan|upgrade|pay|combien|prix|tarif|abonnement|payant|is (it|the trial) free|c'est gratuit)/i.test(lower)) {
    return { action: 'enquiry_pricing', lang, tenantSlug: null, device: null };
  }

  // 3. Duration / how-it-works questions
  if (/(how long|duration|how does it work|what is|combien de temps|durée|duree|comment ça marche|comment ca marche)/i.test(lower)) {
    return { action: 'enquiry_info', lang, tenantSlug: null, device: null };
  }

  // 4. Channel / content enquiries
  if (/(channel|channels|movies|series|sports?|vod|content|chaîne|chaine|chaînes|chaines|films?|série|serie)/i.test(lower)) {
    return { action: 'enquiry_channels', lang, tenantSlug: null, device: null };
  }

  // 5. Explicit trial requests
  const isStandaloneCommand = /^(trial|free trial|test|demo|démo|essai|essai gratuit|m3u|iptv trial)[!.?\s]*$/i.test(lower);
  const isTrialRequestPhrase =
    /(want|need|get|send|give|create|start|request|can i (have|get)|could i (have|get)|like|veux|voudrais|besoin|donne|envoyer|tester|essayer).*\b(trial|test|demo|démo|essai|m3u|link|lien)\b/i.test(lower) ||
    /\b(free trial|test line|essai gratuit|24h trial|24 hour trial)\b/i.test(lower);

  if (isStandaloneCommand || isTrialRequestPhrase || requestedPanel) {
    // If they already named their TV/device (or named a specific panel), create right away!
    if (device || requestedPanel) {
      return { action: 'create_trial', lang, tenantSlug: requestedPanel, device };
    }
    // Otherwise ask what TV/device they have first
    return { action: 'ask_device', lang, tenantSlug: null, device: null };
  }

  // 6. Pure device / app / setup question without asking for trial
  if (device || /(device|tivimate|smarters|install|setup|appareil|installer)/i.test(lower)) {
    return { action: 'enquiry_devices', lang, tenantSlug: null, device };
  }

  // 7. Pure greetings
  if (/^(hi|hello|hey|yo|hola|bonjour|salut|bonsoir|coucou|good\s*(morning|afternoon|evening)|how are you|how r u|what's up|whats up|ça va|ca va)\b/i.test(lower)) {
    return { action: 'greeting', lang, tenantSlug: null, device: null };
  }

  // 8. General enquiry
  return { action: 'enquiry_general', lang, tenantSlug: null, device: null };
}

function buildReply(action, lang = 'fr', customSettings = {}) {
  const fr = lang !== 'en';

  switch (action) {
    case 'ask_device':
      if (fr && customSettings.ask_device_fr) return customSettings.ask_device_fr;
      if (!fr && customSettings.ask_device_en) return customSettings.ask_device_en;
      return fr
        ? '📺 Sur quel *appareil / TV* souhaitez-vous tester l\'IPTV ?\n\nRépondez avec le numéro ou le nom :\n1️⃣ *Smart TV* (Samsung / LG)\n2️⃣ *Android TV / Firestick / Box*\n3️⃣ *Téléphone* (Android / iPhone)\n4️⃣ *PC / Mac*'
        : '📺 Which *TV or device* will you use for your free trial?\n\nPlease reply with the number or name:\n1️⃣ *Smart TV* (Samsung / LG)\n2️⃣ *Android TV / Firestick / Box*\n3️⃣ *Phone / Tablet* (Android / iPhone)\n4️⃣ *PC / Mac*';

    case 'greeting':
      if (fr && customSettings.greeting_fr) return customSettings.greeting_fr;
      if (!fr && customSettings.greeting_en) return customSettings.greeting_en;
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
        ? 'ℹ️ Notre essai gratuit vous donne accès à nos chaînes TV en direct, Films et Séries afin de tester la qualité sur votre appareil.\n\n📺 Répondez *essai* quand vous êtes prêt !'
        : 'ℹ️ Our free trial gives you access to Live TV channels, Movies, and Series so you can test the quality on your device.\n\n📺 Reply *trial* whenever you\'re ready!';

    case 'enquiry_channels':
      return fr
        ? '📺 Notre service inclut nos bouquets complets : chaînes TV en direct (France, Afrique, Europe, USA, Sport), ainsi qu\'un large catalogue de Films et Séries (VOD).\n\nRépondez *essai* pour recevoir un test gratuit !'
        : '📺 Our service includes Live TV channels (Sports, US, UK, France, Africa, International) plus a huge library of Movies and Series (VOD).\n\nReply *trial* anytime to get a free test!';

    case 'enquiry_devices':
      return fr
        ? '📱 Compatible avec *Smart TV (Samsung/LG), Android TV, Firestick, téléphone Android, iPhone/iPad et PC/Mac* via IPTV Smarters, TiviMate ou VLC.\n\nRépondez *essai* pour recevoir votre lien M3U gratuit !'
        : '📱 Works on *Smart TVs (Samsung/LG), Android TV, Firestick, Android, iPhone/iPad, and PC/Mac* using IPTV Smarters, TiviMate, or VLC.\n\nReply *trial* whenever you\'d like your free M3U link!';

    case 'non_text':
      return fr
        ? '👋 Merci pour votre message ! Veuillez écrire votre question par texte, ou répondez *essai* (ou *trial*) pour recevoir un essai gratuit.'
        : '👋 Thanks for your message! Please type your question, or reply with the word *trial* (or *essai*) to get a free IPTV trial.';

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
  detectDevice,
  getDeviceTip,
};
