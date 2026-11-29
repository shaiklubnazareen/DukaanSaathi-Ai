import {
  clearAllShopMemories,
  deleteShopMemory,
  saveShopMemory,
  updateShopMemory,
} from '../storage/shopStore';
import {
  MemoryCategory,
  ShopMemory,
  ShopState,
  VoiceLanguage,
  VoiceTopIntent,
} from '../types';
import { transliterateIndicWord } from './shopQuery';
import { parseVoiceTransaction } from './voiceParser';

type LanguageMap<T> = {
  en: T;
  hi: T;
  te: T;
  ta: T;
  kn: T;
  ml: T;
  mr: T;
  bn: T;
};

export function detectUtteranceLanguage(
  text: string,
  fallback: VoiceLanguage
): VoiceLanguage {
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te-IN';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta-IN';
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kn-IN';
  if (/[\u0D00-\u0D7F]/.test(text)) return 'ml-IN';
  if (/[\u0980-\u09FF]/.test(text)) return 'bn-IN';
  if (/[\u0A00-\u0A7F]/.test(text)) return fallback;

  const lower = text.toLowerCase();

  if (
    /\b(yaad|rakhna|rakho|dilana|dukaan|rehti|rehta|khulti|khulta|kitne baje|kis din|kab aata|hata do|hatao|mita do|badal|badlo|bhool jao|meri|mera|batayein|batao)\b/.test(
      lower
    )
  ) {
    return 'hi-IN';
  }

  if (
    /\b(gurthunchuko|gurthu|pettuko|gurthupettuko|gurthunchaku|marchipo|tolaginchu|teeseyyi|eppudu|ye roju|ae roju|untundi|terustaru|terustam|moosi|cheppu|aadivaram|somavaram|marchu|marcheyyi|maa shop)\b/.test(
      lower
    )
  ) {
    return 'te-IN';
  }

  if (
    /\b(ninaivu|nyabagam|vaithu|vechuko|marakka|marandhu|kadai|eppadi|enna|epothu)\b/.test(
      lower
    )
  ) {
    return 'ta-IN';
  }

  if (
    /\b(guruthu|nenapu|ittuko|mareyabeda|angadi|hege|yaavaga|heli)\b/.test(
      lower
    )
  ) {
    return 'kn-IN';
  }

  if (
    /\b(ormikkuka|orkuka|marakkaruthu|kadha|kadayil|eppol|parayuka)\b/.test(
      lower
    )
  ) {
    return 'ml-IN';
  }

  if (
    /\b(aathvan|lakshat|theva|dukkan|sanga|kadhi|sang)\b/.test(
      lower
    )
  ) {
    return 'mr-IN';
  }

  if (
    /\b(mone|mone rakh|rakhbe|dokaan|kobe|bolun|bhule)\b/.test(
      lower
    )
  ) {
    return 'bn-IN';
  }

  return fallback;
}

function pickLang<T>(lang: VoiceLanguage, map: LanguageMap<T>): T {
  switch (lang) {
    case 'hi-IN':
      return map.hi;
    case 'te-IN':
      return map.te;
    case 'ta-IN':
      return map.ta;
    case 'kn-IN':
      return map.kn;
    case 'ml-IN':
      return map.ml;
    case 'mr-IN':
      return map.mr;
    case 'bn-IN':
      return map.bn;
    default:
      return map.en;
  }
}

function toSecondPersonDisplay(content: string, lang: VoiceLanguage): string {
  let text = content.trim();
  if (!text) return text;

  if (lang === 'hi-IN') {
    return text
      .replace(/मेरी/g, 'आपकी')
      .replace(/मेरा/g, 'आपका')
      .replace(/मेरे/g, 'आपके')
      .replace(/मुझे/g, 'आपको')
      .replace(/मैंने/g, 'आपने')
      .replace(/\bMeri\b/g, 'Aapki')
      .replace(/\bmeri\b/g, 'aapki')
      .replace(/\bMera\b/g, 'Aapka')
      .replace(/\bmera\b/g, 'aapka')
      .replace(/\bMere\b/g, 'Aapke')
      .replace(/\bmere\b/g, 'aapke')
      .replace(/\bMujhe\b/g, 'Aapko')
      .replace(/\bmujhe\b/g, 'aapko')
      .replace(/\bMaine\b/g, 'Aapne')
      .replace(/\bmaine\b/g, 'aapne');
  }

  if (lang === 'te-IN') {
    return text
      .replace(/మా\s+/g, 'మీ ')
      .replace(/నా\s+/g, 'మీ ')
      .replace(/నేను\s+/g, 'మీరు ')
      .replace(/నాకు\s+/g, 'మీకు ')
      .replace(/\bMaa\b/g, 'Mee')
      .replace(/\bmaa\b/g, 'mee')
      .replace(/\bNaa\b/g, 'Mee')
      .replace(/\bnaa\b/g, 'mee')
      .replace(/\bNenu\b/g, 'Meeru')
      .replace(/\bnenu\b/g, 'meeru')
      .replace(/\bNaku\b/g, 'Meeku')
      .replace(/\bnaku\b/g, 'meeku');
  }

  // English first-person to second-person phrasing.
  text = text
    .replace(/\bMy\b/g, 'Your')
    .replace(/\bmy\b/g, 'your')
    .replace(/\bI need to\b/gi, 'you need to')
    .replace(/\bI have to\b/gi, 'you have to')
    .replace(/\bI am\b/gi, 'you are')
    .replace(/\bI\b/g, 'you');

  if (/^[a-z]/.test(text)) {
    text = text.charAt(0).toUpperCase() + text.slice(1);
  }

  return text;
}

function lowercaseLeadForClause(text: string): string {
  if (/^(Your|You)\b/.test(text)) {
    return text.charAt(0).toLowerCase() + text.slice(1);
  }
  return text;
}

const CONCEPT_SYNONYMS: Record<string, string> = {
  // Shop
  shop: 'shop',
  store: 'shop',
  dukaan: 'shop',
  dukan: 'shop',
  angadi: 'shop',

  // Closed / holiday
  close: 'closed',
  closed: 'closed',
  closes: 'closed',
  closing: 'closed',
  holiday: 'closed',
  off: 'closed',
  band: 'closed',
  bandh: 'closed',
  chhutti: 'closed',
  chutti: 'closed',
  moosi: 'closed',
  musi: 'closed',
  selavu: 'closed',

  // Open
  open: 'open',
  opens: 'open',
  opening: 'open',
  khul: 'open',
  khulti: 'open',
  khulta: 'open',
  khol: 'open',
  terichi: 'open',
  terustaru: 'open',
  terustam: 'open',
  teruchukuntundi: 'open',

  // Time
  time: 'time',
  timing: 'time',
  timings: 'time',
  hours: 'time',
  am: 'time',
  pm: 'time',
  baje: 'time',
  gantalaku: 'time',
  gantalu: 'time',
  samayam: 'time',

  // Weekdays
  sunday: 'sunday',
  ravivar: 'sunday',
  ravivaar: 'sunday',
  itvar: 'sunday',
  itvaar: 'sunday',
  aadivaram: 'sunday',
  adivaram: 'sunday',
  monday: 'monday',
  somvar: 'monday',
  somvaar: 'monday',
  somavaram: 'monday',
  tuesday: 'tuesday',
  mangalvar: 'tuesday',
  mangalvaar: 'tuesday',
  mangalavaram: 'tuesday',
  wednesday: 'wednesday',
  budhvar: 'wednesday',
  budhvaar: 'wednesday',
  budhavaram: 'wednesday',
  thursday: 'thursday',
  guruvar: 'thursday',
  guruvaar: 'thursday',
  guruvaram: 'thursday',
  friday: 'friday',
  shukravar: 'friday',
  shukravaar: 'friday',
  shukravaram: 'friday',
  saturday: 'saturday',
  shanivar: 'saturday',
  shanivaar: 'saturday',
  shanivaram: 'saturday',

  // Frequency
  day: 'day',
  din: 'day',
  roju: 'day',
  every: 'every',
  har: 'every',
  prati: 'every',
  prathi: 'every',

  // Supplier / visit
  supplier: 'supplier',
  distributor: 'supplier',
  wholesaler: 'supplier',
  vendor: 'supplier',
  visit: 'visit',
  visits: 'visit',
  comes: 'visit',
  come: 'visit',
  aata: 'visit',
  aate: 'visit',
  vastadu: 'visit',
  vastaru: 'visit',
  vastundi: 'visit',

  // Orders
  order: 'order',
  mangwana: 'order',
  mangana: 'order',
  restock: 'order',
  tomorrow: 'tomorrow',
  kal: 'tomorrow',
  repu: 'tomorrow',
  today: 'today',
  aaj: 'today',

  // Products
  rice: 'rice',
  chawal: 'rice',
  chaval: 'rice',
  biyyam: 'rice',
  sugar: 'sugar',
  cheeni: 'sugar',
  chini: 'sugar',
  panchadara: 'sugar',
  oil: 'oil',
  tel: 'oil',
  nune: 'oil',
  milk: 'milk',
  doodh: 'milk',
  paalu: 'milk',
  palu: 'milk',
  tea: 'tea',
  chai: 'tea',
  soap: 'soap',
  sabun: 'soap',
  sabbu: 'soap',
};

const INDIC_CONCEPT_REPLACEMENTS: [RegExp, string][] = [
  // Hindi
  [/दुकान|शॉप/g, ' shop '],
  [/बंद/g, ' closed '],
  [/खुलती|खुलता|खुलते|खोलते/g, ' open '],
  [/रविवार|इतवार/g, ' sunday '],
  [/सोमवार/g, ' monday '],
  [/मंगलवार/g, ' tuesday '],
  [/बुधवार/g, ' wednesday '],
  [/गुरुवार|बृहस्पतिवार/g, ' thursday '],
  [/शुक्रवार/g, ' friday '],
  [/शनिवार/g, ' saturday '],
  [/दिन/g, ' day '],
  [/हर/g, ' every '],
  [/बजे|समय|टाइम/g, ' time '],
  [/सप्लायर|डिस्ट्रीब्यूटर/g, ' supplier '],
  [/आता|आते|आती/g, ' visit '],
  [/ऑर्डर|मंगवाना|मंगाना/g, ' order '],
  [/कल/g, ' tomorrow '],
  [/चावल/g, ' rice '],
  [/चीनी|शक्कर/g, ' sugar '],
  [/तेल/g, ' oil '],
  [/दूध/g, ' milk '],

  // Telugu
  [/షాప్|దుకాణం|అంగడి/g, ' shop '],
  [/మూసి|మూత|సెలవు/g, ' closed '],
  [/తెరిచి|తెరుస్తారు|తెరుస్తాం|ఓపెన్/g, ' open '],
  [/ఆదివారం/g, ' sunday '],
  [/సోమవారం/g, ' monday '],
  [/మంగళవారం/g, ' tuesday '],
  [/బుధవారం/g, ' wednesday '],
  [/గురువారం/g, ' thursday '],
  [/శుక్రవారం/g, ' friday '],
  [/శనివారం/g, ' saturday '],
  [/రోజు/g, ' day '],
  [/ప్రతి/g, ' every '],
  [/గంటలకు|సమయం|టైమ్|టైం/g, ' time '],
  [/సప్లయర్/g, ' supplier '],
  [/వస్తాడు|వస్తారు|వస్తుంది/g, ' visit '],
  [/ఆర్డర్/g, ' order '],
  [/రేపు/g, ' tomorrow '],
  [/బియ్యం/g, ' rice '],
  [/చక్కెర|పంచదార/g, ' sugar '],
  [/నూనె/g, ' oil '],
  [/పాలు/g, ' milk '],

  // Tamil
  [/கடை|கடைக்கு|கடையில்/g, ' shop '],
  [/மூடு|மூடுகிறது|மூடப்படும்|விடுமுறை/g, ' closed '],
  [/திற|திறக்கும்|திறக்கிறது/g, ' open '],
  [/ஞாயிறு|ஞாயிற்றுக்கிழமை/g, ' sunday '],
  [/திங்கள்|திங்கட்கிழமை/g, ' monday '],
  [/செவ்வாய்|செவ்வாய்க்கிழமை/g, ' tuesday '],
  [/புதன்|புதன்கிழமை/g, ' wednesday '],
  [/வியாழன்|வியாழக்கிழமை/g, ' thursday '],
  [/வெள்ளி|வெள்ளிக்கிழமை/g, ' friday '],
  [/சனி|சனிக்கிழமை/g, ' saturday '],
  [/நாள்/g, ' day '],
  [/ஒவ்வொரு/g, ' every '],
  [/நேரம்|மணி/g, ' time '],
  [/சப்ளையர்|விநியோகஸ்தர்/g, ' supplier '],
  [/வருகிறார்|வருவார்|வரும்/g, ' visit '],
  [/ஆர்டர்|வாங்க/g, ' order '],
  [/நாளை/g, ' tomorrow '],
  [/அரிசி/g, ' rice '],
  [/சர்க்கரை/g, ' sugar '],
  [/எண்ணெய்/g, ' oil '],
  [/பால்/g, ' milk '],

  // Kannada
  [/ಅಂಗಡಿ|ದುಕಾಣ/g, ' shop '],
  [/ಮುಚ್ಚು|ಮುಚ್ಚಿರುತ್ತದೆ|ರಜೆ/g, ' closed '],
  [/ತೆರೆ|ತೆರೆಯುತ್ತದೆ|ತೆರೆದಿರುತ್ತದೆ/g, ' open '],
  [/ಭಾನುವಾರ/g, ' sunday '],
  [/ಸೋಮವಾರ/g, ' monday '],
  [/ಮಂಗಳವಾರ/g, ' tuesday '],
  [/ಬುಧವಾರ/g, ' wednesday '],
  [/ಗುರುವಾರ/g, ' thursday '],
  [/ಶುಕ್ರವಾರ/g, ' friday '],
  [/ಶನಿವಾರ/g, ' saturday '],
  [/ದಿನ/g, ' day '],
  [/ಪ್ರತಿ/g, ' every '],
  [/ಸಮಯ|ಗಂಟೆ/g, ' time '],
  [/ಸರಬರಾಜುದಾರ|ಸಪ್ಲೈಯರ್/g, ' supplier '],
  [/ಬರುತ್ತಾರೆ|ಬರುತ್ತಾನೆ|ಬರುತ್ತದೆ/g, ' visit '],
  [/ಆರ್ಡರ್/g, ' order '],
  [/ನಾಳೆ/g, ' tomorrow '],
  [/ಅಕ್ಕಿ/g, ' rice '],
  [/ಸಕ್ಕರೆ/g, ' sugar '],
  [/ಎಣ್ಣೆ/g, ' oil '],
  [/ಹಾಲು/g, ' milk '],

  // Malayalam
  [/കട|കടയിൽ|കടയ്ക്ക്/g, ' shop '],
  [/അടയ്ക്ക|അടച്ച|അവധി/g, ' closed '],
  [/തുറക്ക|തുറക്കും|തുറന്ന/g, ' open '],
  [/ഞായറാഴ്ച/g, ' sunday '],
  [/തിങ്കളാഴ്ച/g, ' monday '],
  [/ചൊവ്വാഴ്ച/g, ' tuesday '],
  [/ബുധനാഴ്ച/g, ' wednesday '],
  [/വ്യാഴാഴ്ച/g, ' thursday '],
  [/വെള്ളിയാഴ്ച/g, ' friday '],
  [/ശനിയാഴ്ച/g, ' saturday '],
  [/ദിവസം/g, ' day '],
  [/എല്ലാ/g, ' every '],
  [/സമയം|മണി/g, ' time '],
  [/സപ്ലയർ|വിതരണക്കാരൻ/g, ' supplier '],
  [/വരുന്നു|വരും/g, ' visit '],
  [/ഓർഡർ/g, ' order '],
  [/നാളെ/g, ' tomorrow '],
  [/അരി/g, ' rice '],
  [/പഞ്ചസാര/g, ' sugar '],
  [/എണ്ണ/g, ' oil '],
  [/പാൽ/g, ' milk '],

  // Bengali
  [/দোকান/g, ' shop '],
  [/বন্ধ/g, ' closed '],
  [/খোলে|খোলা/g, ' open '],
  [/রবিবার/g, ' sunday '],
  [/সোমবার/g, ' monday '],
  [/মঙ্গলবার/g, ' tuesday '],
  [/বুধবার/g, ' wednesday '],
  [/বৃহস্পতিবার/g, ' thursday '],
  [/শুক্রবার/g, ' friday '],
  [/শনিবার/g, ' saturday '],
  [/দিন/g, ' day '],
  [/প্রতি/g, ' every '],
  [/সময়|ঘণ্টা/g, ' time '],
  [/সরবরাহকারী/g, ' supplier '],
  [/আসে|আসেন/g, ' visit '],
  [/অর্ডার/g, ' order '],
  [/আগামীকাল/g, ' tomorrow '],
  [/চাল/g, ' rice '],
  [/চিনি/g, ' sugar '],
  [/তেল/g, ' oil '],
  [/দুধ/g, ' milk '],
];

const STOP_KEYWORDS = new Set([
  'remember', 'that', 'remind', 'me', 'to', 'please', 'keep', 'in', 'mind',
  'note', 'my', 'your', 'the', 'is', 'are', 'was', 'at', 'on', 'a', 'an',
  'for', 'of', 'i', 'need', 'which', 'what', 'when', 'where', 'who', 'does',
  'do', 'did', 'ask', 'you', 'about', 'memory', 'reminder', 'update', 'change',
  'edit', 'modify', 'delete', 'remove', 'forget', 'erase', 'clear', 'now',
  'actually', 'from', 'instead', 'meri', 'mera', 'mere', 'aapki', 'aapka',
  'aapke', 'kis', 'kab', 'kya', 'hai', 'hain', 'rehti', 'rehta', 'ka', 'ke',
  'ki', 'ko', 'se', 'ab', 'karo', 'kar', 'do', 'hata', 'hatao', 'mita',
  'badal', 'badlo', 'badalkar', 'jagah', 'wali', 'wala', 'baat', 'maa', 'naa',
  'mee', 'ye', 'ae', 'eppudu', 'untundi', 'undi', 'emi', 'em', 'cheppu',
  'tell', 'yaad', 'rakhna', 'rakho', 'mat', 'bhool', 'jao', 'gurthunchuko',
  'gurthu', 'pettuko', 'gurthunchaku', 'marchipo', 'tolaginchu', 'teeseyyi',
  'teesi', 'marchu', 'marcheyyi', 'ippudu', 'badulu', 'ani', 'padti', 'padta',
  'cheyyi', 'cheyandi',
]);

export function extractMemoryKeywords(text: string): string[] {
  let working = text
    .toLowerCase()
    .replace(/[?!.,।'"()\-–—:;/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  for (const [pattern, rep] of INDIC_CONCEPT_REPLACEMENTS) {
    working = working.replace(pattern, rep);
  }

  const rawWords = working.split(/\s+/).filter(Boolean);
  const keywords = new Set<string>();

  for (const w of rawWords) {
    const roman = transliterateIndicWord(w).toLowerCase();
    if (!roman) continue;
    const mapped = CONCEPT_SYNONYMS[roman] || roman;
    if (STOP_KEYWORDS.has(mapped)) continue;
    if (mapped.length >= 2) keywords.add(mapped);
  }

  return Array.from(keywords);
}

export function classifyMemoryCategory(
  text: string,
  keywords: string[]
): MemoryCategory {
  const kSet = new Set(keywords);
  const lower = text.toLowerCase();

  if (
    kSet.has('supplier') ||
    /supplier|distributor|wholesaler|सप्लायर|సప్లయర్|சப்ளையர்|ಸರಬರಾಜುದಾರ|വിതരണക്കാരൻ|সরবরাহকারী/.test(
      lower
    )
  ) {
    return 'supplier';
  }

  if (
    kSet.has('shop') ||
    kSet.has('closed') ||
    kSet.has('open') ||
    kSet.has('time') ||
    kSet.has('sunday') ||
    kSet.has('monday') ||
    kSet.has('tuesday') ||
    kSet.has('wednesday') ||
    kSet.has('thursday') ||
    kSet.has('friday') ||
    kSet.has('saturday')
  ) {
    return 'shop_schedule';
  }

  if (
    kSet.has('order') ||
    kSet.has('rice') ||
    kSet.has('sugar') ||
    kSet.has('oil') ||
    kSet.has('milk') ||
    kSet.has('tea') ||
    kSet.has('soap')
  ) {
    return 'inventory_reminder';
  }

  return 'general_reminder';
}

export function extractMemoryPayload(raw: string): {
  content: string;
  keywords: string[];
  category: MemoryCategory;
} {
  let cleaned = raw.trim();

  // English wrappers
  cleaned = cleaned
    .replace(
      /^(?:please\s+)?(?:update|change|edit|modify|correct)\s+(?:the\s+|my\s+)?(?:memory|reminder|note)\s*(?:that\s+|to\s+|:|-)?\s*/i,
      ''
    )
    .replace(
      /^(?:please\s+)?(?:update|change|edit|modify|correct)\s+(?:that\s+|to\s+)?/i,
      ''
    )
    .replace(
      /^(?:remember\s+instead\s+(?:that\s+)?|instead\s+of\s+[^,]+,\s*|actually,?\s+)/i,
      ''
    )
    .replace(
      /^(?:please\s+)?(?:remember\s+(?:that\s+)?|remind\s+me\s+(?:that\s+|to\s+)?|keep\s+in\s+mind\s+(?:that\s+)?|don't\s+forget\s+(?:that\s+|to\s+)?|note\s+(?:that|down)\s+|save\s+(?:this\s+)?memory\s*:?\s*)/i,
      ''
    );

  // Hindi wrappers
  cleaned = cleaned
    .replace(
      /^(?:मेमोरी\s*(?:अपडेट|बदलो|बदलें)|रिमाइंडर\s*(?:अपडेट|बदलो|बदलें)|अपडेट\s*(?:करो|करें|करना)|बदल\sकर)\s*(?:कि|की|:|-|,)?\s*/i,
      ''
    )
    .replace(
      /^(?:याद\sरखना|याद\sरखो|याद\sदिलाना|ध्यान\sरखना|नोट\sकर\sलो|yaad\srakhna|yaad\srakho|yaad\sdilana|dhyan\srakhna|update\skaro|memory\supdate\skaro|memory\sbadal\sdo)\s*(?:कि|की|ki|,|:|-)?\s*/i,
      ''
    );

  // Telugu wrappers
  cleaned = cleaned
    .replace(
      /^(?:మెమరీ\s*(?:అప్డేట్|మార్చు|మార్చండి)|రిమైండర్\s*(?:అప్డేట్|మార్చు)|అప్డేట్\s*(?:చెయ్యి|చేయండి))\s*(?:అని|:|-|,)?\s*/i,
      ''
    )
    .replace(
      /^(?:గుర్తుంచుకో|గుర్తు\sపెట్టుకో|గుర్తుపెట్టుకో|గుర్తు\sచేయి|gurthunchuko|gurthu\spettuko|gurthupettuko|memory\smarchu|update\scheyyi)\s*(?:అని|ani|,|:|-)?\s*/i,
      ''
    );

  // Tamil wrappers
  cleaned = cleaned.replace(
    /^(?:நினைவில்\sவைத்துக்கொள்|நினைவில்\sவை|மறக்காதே|நினைவூட்டு)\s*/i,
    ''
  );

  // Kannada wrappers
  cleaned = cleaned.replace(
    /^(?:ನೆನಪಿಟ್ಟುಕೋ|ನೆನಪಿಡಿ|ಮರೆಯಬೇಡ|ನೆನಪಿಸು)\s*/i,
    ''
  );

  // Malayalam wrappers
  cleaned = cleaned.replace(
    /^(?:ഓർമ്മിക്കുക|ഓർത്തുവയ്ക്കുക|മറക്കരുത്|ഓർമ്മിപ്പിക്കുക)\s*/i,
    ''
  );

  // Marathi wrappers
  cleaned = cleaned.replace(
    /^(?:लक्षात\sठेवा|लक्षात\sठेव|आठवण\sठेवा|विसरू\sनका)\s*/i,
    ''
  );

  // Bengali wrappers
  cleaned = cleaned.replace(
    /^(?:মনে\sরাখুন|মনে\sরাখ|ভুলবেন\sনা|মনে\sকরিয়ে\sদিন)\s*/i,
    ''
  );

  cleaned = cleaned
    .replace(/[.,।!]\s*$/i, '')
    .replace(
      /\bfrom\s+(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|\d{1,2}(?::\d{2})?\s(?:am|pm)?)\s+to\s+/i,
      ' is '
    )
    .replace(
      /\b(shop\s+(?:closed|closing|open|opening)\s+day|supplier\s+visit\s+day|opening\s+time|closing\s+time)\s+to\s+/i,
      '$1 is '
    )
    .replace(/^[,.\-:\s]+/, '')
    .trim();

  if (!cleaned) cleaned = raw.trim();

  if (/^[a-z]/.test(cleaned)) {
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }

  if (!/[.!?।]$/.test(cleaned)) {
    cleaned = `${cleaned}.`;
  }

  const keywords = extractMemoryKeywords(cleaned);
  const category = classifyMemoryCategory(cleaned, keywords);

  return { content: cleaned, keywords, category };
}

function isClearAllMemories(text: string): boolean {
  return (
    /\b(delete all|remove all|clear all|forget all|erase all)\s+(?:memories|reminders)\b/i.test(
      text
    ) ||
    /\b(sab|saari|sari|sabhi|anni)\s+(?:memory|memories|reminder|reminders)\s+(?:delete|remove|clear|hata|saaf|teeseyyi|tolaginchu)\b/i.test(
      text
    ) ||
    /(सारी\sमेमोरी|सभी\sमेमोरी|सब\sयादें|అన్నీ\sమెమరీ|అన్ని\sమెమరీలు|எல்லா\sநினைவுகள்|ಎಲ್ಲಾ\sನೆನಪುಗಳು|എല്ലാ\sഓർമ്മകൾ|सर्व\sमेमरी|সব\sমেমরি).*(?:डिलीट|हटा|साफ|मिटा|డిలీట్|తొలగించు|తీసేయి|நீக்கு|ಅಳಿಸು|ഇല്ലാതാക്കുക|delete|কেটে)/.test(
      text
    )
  );
}

function isExplicitDeleteMemory(text: string): boolean {
  if (isClearAllMemories(text)) return true;

  // Protect stock/transaction statements from memory-delete classification.
  if (
    /\b(from stock|to stock|stock|product|bill|invoice|sale|udhaar|udhar|appu)\b/i.test(
      text
    )
  ) {
    if (!/\b(memory|reminder|yaad|gurthu|remember)\b/i.test(text)) {
      return false;
    }
  }

  return (
    /\b(forget|delete memory|remove memory|clear memory|erase memory|delete reminder|remove reminder|clear reminder|don't remind me|bhool jao|yaad mat rakho|mat yaad rakho|marchipo|gurthu unchaku|gurthunchaku|gurthu pettukoku)\b/i.test(
      text
    ) ||
    (/\b(delete|remove|erase|clear|hata do|hatao|mita do|tolaginchu|teeseyyi|teesi veyyi)\b/i.test(
      text
    ) &&
      /\b(memory|reminder|note|yaad|gurthu|closed|open|timing|supplier|order|sunday|monday|tuesday|wednesday|thursday|friday|saturday|rice|sugar|milk|oil)\b/i.test(
        text
      )) ||
    /(भूल\sजाओ|याद\sमत\sरखो|मत\sयाद\sरखो|मेमोरी\s(?:डिलीट|हटा|मिटा|साफ)|रिमाइंडर\s*(?:डिलीट|हटा|मिटा)|हटा\sदो|डिलीट\sकरो|मिटा\sदो|మర్చిపో|గుర్తు\sఉంచకు|గుర్తుంచుకోకు|మెమరీ\s*(?:తొలగించు|తీసేయి|డిలీట్)|రిమైండర్\s*(?:తొలగించు|తీసేయి|డిలీట్)|தவிர்|நீக்கு|அழி|ನೆನಪನ್ನು\sಅಳಿಸು|ಅಳಿಸು|ഓർമ്മ\sമായ്ക്കുക|ഓർമ്മ\sനീക്കുക|लक्षात\sठेवू\sनका|मेमरी\sकाढ|মুছে\sদিন|মনে\sরাখবেন\sনা)/.test(
      text
    )
  );
}

function isExplicitUpdateMemory(text: string): boolean {
  const lower = text.toLowerCase();

  if (
    /\b(update|change|edit|modify|correct)\s+(?:the\s+|my\s+|that\s+)?(?:memory|reminder|note|shop\s+(?:timing|timings|hours|open|opening|close|closed|closing)|supplier\s+(?:visit|day|schedule))\b/i.test(
      lower
    ) ||
    /\b(remember instead|update that|instead of|now my shop|actually my shop|ki jagah|ab meri dukaan|ippudu maa shop)\b/i.test(
      lower
    )
  ) {
    return true;
  }

  if (
    (/\b(update|change|edit|badal|badlo|badalkar|marchu|marcheyyi)\b/i.test(
      lower
    ) &&
      /\b(memory|reminder|shop|dukaan|closed|open|opens|time|timing|supplier|order|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.test(
        lower
      )) ||
    /(मेमोरी\s*(?:अपडेट|बदलो|बदलें)|रिमाइंडर\s*(?:अपडेट|बदलो)|समय\sबदल|दुकान.(?:बदल|की\sजगह)|सप्लायर.(?:बदल|की\sजगह)|अब\sमेरी\sदुकान|మెమరీ\s(?:అప్డేట్|మార్చు|మార్చండి)|రిమైండర్\s*(?:అప్డేట్|మార్చు)|షాప్.(?:మార్చు|బదులు)|సప్లయర్.(?:మార్చు|బదులు)|ఇప్పుడు\sమా\sషాప్|అని\sమార్చు|అప్డేట్\sచెయ్యి|நினைவில்\sமாற்ற|மாற்று|ನೆನಪು\sಬದಲಿಸು|ಬದಲಿಸು|ഓർമ്മ\sമാറ്റുക|മാറ്റുക|लक्षात\sबदल|बदल|মনে\sপরিবর্তন|পরিবর্তন)/.test(
      text
    )
  ) {
    return true;
  }

  return false;
}

function isMemoryListQuestion(text: string): boolean {
  return (
    /\b(what did i ask you to remember|what did i tell you to remember|what do you remember|show my memories|list memories|my memories|my reminders
