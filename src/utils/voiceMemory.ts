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

export function detectUtteranceLanguage(
  text: string,
  fallback: VoiceLanguage
): VoiceLanguage {
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te-IN';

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

  return fallback;
}

function pickLang<T>(lang: VoiceLanguage, map: { en: T; hi: T; te: T }): T {
  if (lang === 'hi-IN') return map.hi;
  if (lang === 'te-IN') return map.te;
  return map.en;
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

  // English first-person -> second-person natural phrasing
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
  // Closed / Holiday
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
  // Days of week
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
  // Frequency / Day
  day: 'day',
  din: 'day',
  roju: 'day',
  every: 'every',
  har: 'every',
  prati: 'every',
  prathi: 'every',
  // Supplier / Visit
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
  // Order / Reminder / Tomorrow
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
];

const STOP_KEYWORDS = new Set([
  'remember', 'that', 'remind', 'me', 'to', 'please', 'keep', 'in', 'mind', 'note',
  'my', 'your', 'the', 'is', 'are', 'was', 'at', 'on', 'a', 'an', 'for', 'of', 'i',
  'need', 'which', 'what', 'when', 'where', 'who', 'does', 'do', 'did', 'ask', 'you',
  'about', 'memory', 'reminder', 'update', 'change', 'edit', 'modify', 'delete',
  'remove', 'forget', 'erase', 'clear', 'now', 'actually', 'from', 'instead',
  'meri', 'mera', 'mere', 'aapki', 'aapka', 'aapke', 'kis', 'kab', 'kya', 'hai', 'hain',
  'rehti', 'rehta', 'ka', 'ke', 'ki', 'ko', 'se', 'ab', 'karo', 'kar', 'do',
  'hata', 'hatao', 'mita', 'badal', 'badlo', 'badalkar', 'jagah', 'wali', 'wala', 'baat',
  'maa', 'naa', 'mee', 'ye', 'ae', 'eppudu', 'untundi', 'undi', 'emi', 'em', 'cheppu', 'tell',
  'yaad', 'rakhna', 'rakho', 'mat', 'bhool', 'jao', 'gurthunchuko', 'gurthu', 'pettuko',
  'gurthunchaku', 'marchipo', 'tolaginchu', 'teeseyyi', 'teesi', 'marchu', 'marcheyyi',
  'ippudu', 'badulu', 'ani', 'padti', 'padta', 'cheyyi', 'cheyandi',
]);

export function extractMemoryKeywords(text: string): string[] {
  let working = text
    .toLowerCase()
    .replace(/[?!.,।'"()\-–—:;/\\]+/g, ' ')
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
    if (mapped.length >= 2) {
      keywords.add(mapped);
    }
  }

  return Array.from(keywords);
}

export function classifyMemoryCategory(text: string, keywords: string[]): MemoryCategory {
  const kSet = new Set(keywords);
  const lower = text.toLowerCase();

  if (kSet.has('supplier') || /supplier|distributor|wholesaler|सप्लायर|సప్లయర్/.test(lower)) {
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

  // Strip leading/trailing memory save, update & reminder wrappers in EN, HI, and TE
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
      /^(?:please\s+)?(?:remember\s+(?:that\s+)?|remind\s+me\s+(?:that\s+|to\s+)?|keep\s+in\s+mind\s+(?:that\s+)?|don'?t\s+forget\s+(?:that\s+|to\s+)?|note\s+(?:that|down)\s+|save\s+(?:this\s+)?memory\s*:?\s*)/i,
      ''
    )
    .replace(
      /^(?:मेमोरी\s*(?:अपडेट|बदलो|बदलें)|रिमाइंडर\s*(?:अपडेट|बदलो|बदलें)|अपडेट\s*(?:करो|करें|करना)|बदल\s*कर)\s*(?:कि|की|:|-|,)?\s*/i,
      ''
    )
    .replace(
      /^(?:याद\s*रखना|याद\s*रखो|याद\s*दिलाना|ध्यान\s*रखना|नोट\s*कर\s*लो|yaad\s*rakhna|yaad\s*rakho|yaad\s*dilana|dhyan\s*rakhna|update\s*karo|memory\s*update\s*karo|memory\s*badal\s*do)\s*(?:कि|की|ki|,|:|-)?\s*/i,
      ''
    )
    .replace(
      /^(?:మెమరీ\s*(?:అప్డేట్|మార్చు|మార్చండి)|రిమైండర్\s*(?:అప్డేట్|మార్చు)|అప్డేట్\s*(?:చెయ్యి|చేయండి))\s*(?:అని|:|-|,)?\s*/i,
      ''
    )
    .replace(
      /^(?:గుర్తుంచుకో|గుర్తు\s*పెట్టుకో|గుర్తుపెట్టుకో|గుర్తు\s*చేయి|gurthunchuko|gurthu\s*pettuko|gurthupettuko|memory\s*marchu|update\s*cheyyi)\s*(?:అని|ani|,|:|-)?\s*/i,
      ''
    )
    .replace(
      /[.,।!\s]*(?:याद\s*रखना|याद\s*रखो|अपडेट\s*करो|बदल\s*दो|yaad\s*rakhna|yaad\s*rakho|update\s*karo|badal\s*do|గుర్తుంచుకో|గుర్తు\s*పెట్టుకో|గుర్తుపెట్టుకో|అని\s*మార్చు|అప్డేట్\s*చెయ్యి|gurthunchuko|gurthu\s*pettuko|ani\s*marchu|marchu)[.,।!\s]*$/i,
      ''
    )
    .replace(/\bfrom\s+(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s+to\s+/i, ' is ')
    .replace(/\b(shop\s+(?:closed|closing|open|opening)\s+day|supplier\s+visit\s+day|opening\s+time|closing\s+time)\s+to\s+/i, '$1 is ')
    .replace(/^[,.\-:\s]+/, '')
    .trim();

  if (!cleaned) {
    cleaned = raw.trim();
  }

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
    /(सारी\s*मेमोरी|सभी\s*मेमोरी|सब\s*यादें|అన్నీ\s*మెమరీ|అన్ని\s*మెమరీలు).*(?:डिलीट|हटा|साफ|मिटा|డిలీట్|తొలగించు|తీసేయి)/.test(
      text
    )
  );
}

function isExplicitDeleteMemory(text: string): boolean {
  if (isClearAllMemories(text)) return true;

  // Protect inventory/transaction statements from false positive on "remove" / "delete"
  if (/\b(from stock|to stock|stock|product|bill|invoice|sale|udhaar|udhar|appu)\b/i.test(text)) {
    if (!/\b(memory|reminder|yaad|gurthu|remember)\b/i.test(text)) {
      return false;
    }
  }

  return (
    /\b(forget|delete memory|remove memory|clear memory|erase memory|delete reminder|remove reminder|clear reminder|don'?t remind me|bhool jao|yaad mat rakho|mat yaad rakho|marchipo|gurthu unchaku|gurthunchaku|gurthu pettukoku)\b/i.test(
      text
    ) ||
    (/\b(delete|remove|erase|clear|hata do|hatao|mita do|tolaginchu|teeseyyi|teesi veyyi)\b/i.test(
      text
    ) &&
      /\b(memory|reminder|note|yaad|gurthu|closed|open|timing|supplier|order|sunday|monday|tuesday|wednesday|thursday|friday|saturday|rice|sugar|milk|oil)\b/i.test(
        text
      )) ||
    /(भूल\s*जाओ|याद\s*मत\s*रखो|मत\s*याद\s*रखो|मेमोरी\s*(?:डिलीट|हटा|मिटा|साफ)|रिमाइंडर\s*(?:डिलीट|हटा|मिटा)|हटा\s*दो|डिलीट\s*करो|मिटा\s*दो|మర్చిపో|గుర్తు\s*ఉంచకు|గుర్తుంచుకోకు|మెమరీ\s*(?:తొలగించు|తీసేయి|డిలీట్)|రిమైండర్\s*(?:తొలగించు|తీసేయి|డిలీట్)|తొలగించు|తీసేయి)/.test(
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
    (/\b(update|change|edit|badal|badlo|badalkar|marchu|marcheyyi)\b/i.test(lower) &&
      /\b(memory|reminder|shop|dukaan|closed|open|opens|time|timing|supplier|order|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.test(
        lower
      )) ||
    /(मेमोरी\s*(?:अपडेट|बदलो|बदलें)|रिमाइंडर\s*(?:अपडेट|बदलो)|समय\s*बदल|दुकान.*(?:बदल|की\s*जगह)|सप्लायर.*(?:बदल|की\s*जगह)|अब\s*मेरी\s*दुकान|మెమరీ\s*(?:అప్డేట్|మార్చు|మార్చండి)|రిమైండర్\s*(?:అప్డేట్|మార్చు)|షాప్.*(?:మార్చు|బదులు)|సప్లయర్.*(?:మార్చు|బదులు)|ఇప్పుడు\s*మా\s*షాప్|అని\s*మార్చు|అప్డేట్\s*చెయ్యి)/.test(
      text
    )
  ) {
    return true;
  }

  return false;
}

function isMemoryListQuestion(text: string): boolean {
  return (
    /\b(what did i ask you to remember|what did i tell you to remember|what do you remember|show my memories|list memories|my memories|my reminders|what reminders|maine kya yaad|kya yaad rakhne|nenu em gurthu|em gurthunchukomannanu|saved memories)\b/i.test(
      text
    ) ||
    /(मैंने\s*क्या\s*याद|क्या\s*याद\s*रखने|मेरी\s*यादें|सेव\s*की\s*गई\s*मेमोरी|నేను\s*ఏమి\s*గుర్తు|ఏమి\s*గుర్తుంచుకోమన్నాను|సేవ్\s*చేసిన\s*మెమరీలు)/.test(
      text
    )
  );
}

function isMemoryRetrievalQuestion(text: string, memories: ShopMemory[]): boolean {
  if (isMemoryListQuestion(text)) return true;

  const lower = text.toLowerCase();
  const isQuestion =
    /[?]$/.test(text.trim()) ||
    /\b(which|what|when|where|who|how|kis|kab|kaun|kya|kitne|ye|ae|eppudu|emi|em|tell me|batao|cheppu)\b/i.test(
      lower
    ) ||
    /(किस|कब|क्या|कितने|कौन|कहाँ|ఏ\s*రోజు|ఎప్పుడు|ఎన్ని|ఏమి|ఎక్కడ|చెప్పు|बताओ)/.test(text);

  if (!isQuestion) return false;

  if (
    /\b(closed|close|band|bandh|moosi|open|opens|opening|khulti|terichi|terustaru|timing|timings|baje|supplier|visit|order|remind|reminder|remember)\b/i.test(
      lower
    ) ||
    /(बंद|खुलती|खोलते|सप्लायर|ऑर्डर|मूसी|మూసి|తెరిచి|తెరుస్తారు|సప్లయర్|ఆర్డర్|ఆదివారం|रविवार|గుర్తు)/.test(
      text
    )
  ) {
    return true;
  }

  const isBusinessMetric =
    /\b(sale|sales|bikri|cash|udhaar|udhar|appu|baaki|stock|inventory|expense|kharcha|kharch|profit|report)\b/i.test(
      lower
    ) || /(सेल|बिक्री|कैश|उधार|स्टॉक|खर्च|అమ్మకాలు|క్యాష్|అప్పు|స్టాక్|ఖర్చు)/.test(text);

  if (!isBusinessMetric && memories.length > 0) {
    const matches = searchMemories(text, memories);
    if (matches.length > 0 && matches[0].score >= 2) {
      return true;
    }
  }

  return false;
}

function hasFinancialTransactionSignal(text: string): boolean {
  const lower = text.toLowerCase();
  const hasRupeeOrDigitMoney =
    /₹|\b(rs\.?|rupees|rupaye|rupayalu|रुपये|रुपए|రూపాయలు)\b/i.test(lower);
  const hasTxVerb =
    /\b(bought|sold|sell|paid|gave|repay|repayment|udhaar|udhar|appu|expense|kharcha|kharch|becha|becho|kharida|konnadu|diye|diya|ichadu|ichindi|add stock|deduct stock|new product)\b/i.test(
      lower
    ) ||
    /(खरीदा|बेचा|बेचो|दिए|खर्च|उधार|కొన్నాడు|అమ్ము|ఇచ్చాడు|ఖర్చు|అప్పు)/.test(text);

  return hasRupeeOrDigitMoney || hasTxVerb;
}

function isExplicitSaveMemory(text: string): boolean {
  const lower = text.toLowerCase();
  const hasExplicitTrigger =
    /\b(remember|remind me|keep in mind|don'?t forget|note that|note down|save memory|yaad rakhna|yaad rakho|yaad dilana|dhyan rakhna|gurthunchuko|gurthu pettuko|gurthupettuko|note cheyyi)\b/i.test(
      lower
    ) ||
    /(याद\s*रखना|याद\s*रखो|याद\s*दिलाना|ध्यान\s*रखना|नोट\s*कर\s*लो|గుర్తుంచుకో|గుర్తు\s*పెట్టుకో|గుర్తుపెట్టుకో|గుర్తు\s*చేయి|నోట్\s*చెయ్యి)/.test(
      text
    );

  if (hasExplicitTrigger) return true;

  const looksLikeQuestion =
    /[?]$/.test(text.trim()) ||
    /^(which|what|when|where|who|how|kis|kab|kaun|kya|ఏ|ఎప్పుడు)\b/i.test(text.trim());
  if (looksLikeQuestion || hasFinancialTransactionSignal(text)) {
    return false;
  }

  const isImplicitFact =
    /\b(my shop|shop is closed|closed every|opens at|closes at|opening time|closing time|supplier visits|supplier comes|distributor comes|i need to order|need to order|meri dukaan|dukaan har|dukaan .* band|dukaan .* khulti|maa shop)\b/i.test(
      lower
    ) ||
    /(मेरी\s*दुकान|दुकान\s*हर|बंद\s*रहती|खुलती\s*है|सप्लायर\s*हर|మా\s*షాప్|షాప్\s*ప్రతి|మూసి\s*ఉంటుంది|తెరుస్తారు)/.test(
      text
    );

  return isImplicitFact;
}

export function classifyVoiceIntent(
  rawInput: string,
  state: ShopState
): VoiceTopIntent {
  const input = rawInput.trim();
  if (!input) return 'GENERAL_QUERY';

  // Memory intent classifier runs first and cleanly separates memory operations from transactions
  if (isExplicitDeleteMemory(input)) return 'DELETE_MEMORY';
  if (isExplicitUpdateMemory(input)) return 'UPDATE_MEMORY';
  if (isMemoryRetrievalQuestion(input, state.memories || [])) return 'RETRIEVE_MEMORY';
  if (isExplicitSaveMemory(input)) return 'SAVE_MEMORY';

  const draft = parseVoiceTransaction(input, 'en-IN', state.products, state.customers);
  if (draft.intent === 'sale') return 'SALES';
  if (draft.intent === 'expense') return 'EXPENSE';
  if (draft.intent === 'purchase' || draft.intent === 'stock_adjust' || draft.intent === 'product_add') {
    return 'STOCK_UPDATE';
  }
  if (draft.intent === 'repayment' || draft.intent === 'udhaar_add') return 'UDHAR';

  return 'GENERAL_QUERY';
}

export interface MemorySearchMatch {
  memory: ShopMemory;
  score: number;
}

export function searchMemories(query: string, memories: ShopMemory[]): MemorySearchMatch[] {
  if (!memories.length) return [];
  const qKeywords = extractMemoryKeywords(query);
  const qSet = new Set(qKeywords);
  const qLang = detectUtteranceLanguage(query, 'en-IN');

  const scored: MemorySearchMatch[] = [];

  for (const mem of memories) {
    let score = 0;
    const memKeywords = new Set(mem.normalizedKeywords);

    for (const qk of qKeywords) {
      if (memKeywords.has(qk)) {
        score += qk === 'shop' || qk === 'every' || qk === 'day' ? 1 : 2;
      } else if (mem.content.toLowerCase().includes(qk)) {
        score += 1;
      }
    }

    if ((qSet.has('closed') || qSet.has('open') || qSet.has('time')) && mem.category === 'shop_schedule') {
      score += 1;
    }
    if (qSet.has('supplier') && mem.category === 'supplier') {
      score += 2;
    }
    if (qSet.has('order') && mem.category === 'inventory_reminder') {
      score += 2;
    }

    // Small disambiguation preference when multiple memories have the same concept score
    if (score > 0 && mem.language === qLang) {
      score += 0.25;
    }

    if (score >= 1.5) {
      scored.push({ memory: mem, score });
    }
  }

  return scored.sort((a, b) => b.score - a.score);
}

export interface MemoryExecutionResult {
  handled: boolean;
  intent: VoiceTopIntent;
  replyText: string;
  spokenText: string;
  nextState?: ShopState;
  statusTag: string;
  language: VoiceLanguage;
}

export function handleMemoryCommand(
  rawInput: string,
  selectedLang: VoiceLanguage,
  state: ShopState
): MemoryExecutionResult {
  const intent = classifyVoiceIntent(rawInput, state);
  const lang = detectUtteranceLanguage(rawInput, selectedLang);
  const memories = Array.isArray(state.memories) ? state.memories : [];

  if (intent === 'SAVE_MEMORY') {
    const payload = extractMemoryPayload(rawInput);
    const res = saveShopMemory(state, {
      content: payload.content,
      normalizedKeywords: payload.keywords,
      category: payload.category,
      language: lang,
    });

    if (!res.ok) {
      const errMsg = pickLang(lang, {
        en: 'Could not save that information. Please repeat it clearly.',
        hi: 'यह जानकारी सेव नहीं हो पाई। कृपया दोबारा बोलें।',
        te: 'ఆ సమాచారం సేవ్ చేయడం కుదరలేదు. దయచేసి మళ్లీ చెప్పండి.',
      });
      return {
        handled: true,
        intent,
        replyText: errMsg,
        spokenText: errMsg,
        statusTag: 'Memory Error',
        language: lang,
      };
    }

    const display = toSecondPersonDisplay(payload.content, lang);
    const msg = pickLang(lang, {
      en: `I have saved that ${lowercaseLeadForClause(display)}`,
      hi: `मैंने सेव कर लिया है कि ${display}`,
      te: `నేను సేవ్ చేశాను: ${display}`,
    });

    return {
      handled: true,
      intent,
      replyText: msg,
      spokenText: msg,
      nextState: res.state,
      statusTag: 'Memory Saved',
      language: lang,
    };
  }

  if (intent === 'UPDATE_MEMORY') {
    const payload = extractMemoryPayload(rawInput);
    const matches = searchMemories(payload.content, memories);
    const target = matches[0]?.memory || memories.find((m) => m.category === payload.category);
    const display = toSecondPersonDisplay(payload.content, lang);

    if (!target) {
      const res = saveShopMemory(state, {
        content: payload.content,
        normalizedKeywords: payload.keywords,
        category: payload.category,
        language: lang,
      });
      const msg = pickLang(lang, {
        en: `No prior matching memory existed, so I saved that ${lowercaseLeadForClause(display)}`,
        hi: `पहले से ऐसी कोई मेमोरी नहीं थी, इसलिए मैंने सेव कर लिया है कि ${display}`,
        te: `ముందుగా ఇలాంటి మెమరీ లేదు, అందుకే సేవ్ చేశాను: ${display}`,
      });
      return {
        handled: true,
        intent,
        replyText: msg,
        spokenText: msg,
        nextState: res.ok ? res.state : undefined,
        statusTag: 'Memory Updated',
        language: lang,
      };
    }

    const res = updateShopMemory(state, {
      id: target.id,
      content: payload.content,
      normalizedKeywords: payload.keywords,
      category: payload.category,
      language: lang,
    });

    const msg = pickLang(lang, {
      en: `I have updated your saved memory: ${display}`,
      hi: `मैंने आपकी मेमोरी अपडेट कर दी है: ${display}`,
      te: `మీ సేవ్ చేసిన మెమరీ అప్‌డేట్ చేశాను: ${display}`,
    });
    return {
      handled: true,
      intent,
      replyText: msg,
      spokenText: msg,
      nextState: res.ok ? res.state : undefined,
      statusTag: 'Memory Updated',
      language: lang,
    };
  }

  if (intent === 'DELETE_MEMORY') {
    if (memories.length === 0) {
      const msg = pickLang(lang, {
        en: 'That information has not been saved yet, so there is nothing to delete.',
        hi: 'अभी कोई मेमोरी सेव नहीं की गई है, इसलिए डिलीट करने के लिए कुछ नहीं है।',
        te: 'ప్రస్తుతం ఏ మెమరీ సేవ్ చేయబడలేదు, కాబట్టి డిలీట్ చేయడానికి ఏమీ లేదు.',
      });
      return {
        handled: true,
        intent,
        replyText: msg,
        spokenText: msg,
        statusTag: 'Memory Store',
        language: lang,
      };
    }

    if (isClearAllMemories(rawInput)) {
      const count = memories.length;
      const res = clearAllShopMemories(state);
      const msg = pickLang(lang, {
        en: `I have deleted all ${count} saved memories.`,
        hi: `मैंने सभी ${count} सेव की गई मेमोरी डिलीट कर दी हैं।`,
        te: `సేవ్ చేసిన ${count} మెమరీలను డిలీట్ చేశాను.`,
      });
      return {
        handled: true,
        intent,
        replyText: msg,
        spokenText: msg,
        nextState: res.ok ? res.state : undefined,
        statusTag: 'Memory Deleted',
        language: lang,
      };
    }

    const matches = searchMemories(rawInput, memories);
    const target = matches[0]?.memory;
    if (!target) {
      const msg = pickLang(lang, {
        en: 'I could not find a matching saved memory to delete. Please name the memory clearly or remove it from Saved Shop Memories below.',
        hi: 'डिलीट करने के लिए मिलती-जुलती कोई सेव मेमोरी नहीं मिली। कृपया साफ-साफ बताएं कि क्या हटाना है।',
        te: 'డిలీట్ చేయడానికి సరిపోయే సేవ్ మెమరీ దొరకలేదు. దయచేసి ఏ మెమరీ తీసేయాలో స్పష్టంగా చెప్పండి.',
      });
      return {
        handled: true,
        intent,
        replyText: msg,
        spokenText: msg,
        statusTag: 'No Memory Found',
        language: lang,
      };
    }

    const res = deleteShopMemory(state, target.id);
    const display = toSecondPersonDisplay(target.content, lang);
    const msg = pickLang(lang, {
      en: `I have deleted the saved memory: ${display}`,
      hi: `मैंने यह सेव मेमोरी हटा दी है: ${display}`,
      te: `ఈ సేవ్ చేసిన మెమరీని డిలీట్ చేశాను: ${display}`,
    });
    return {
      handled: true,
      intent,
      replyText: msg,
      spokenText: msg,
      nextState: res.ok ? res.state : undefined,
      statusTag: 'Memory Deleted',
      language: lang,
    };
  }

  if (intent === 'RETRIEVE_MEMORY') {
    if (isMemoryListQuestion(rawInput)) {
      if (memories.length === 0) {
        const msg = pickLang(lang, {
          en: 'No shop information or reminders have been saved yet.',
          hi: 'अभी तक कोई दुकान की जानकारी या रिमाइंडर सेव नहीं किया गया है।',
          te: 'ఇప్పటివరకు ఎలాంటి షాప్ సమాచారం లేదా రిమైండర్లు సేవ్ చేయబడలేదు.',
        });
        return {
          handled: true,
          intent,
          replyText: msg,
          spokenText: msg,
          statusTag: 'No Memory Found',
          language: lang,
        };
      }

      const items = memories
        .slice(0, 5)
        .map((m) => toSecondPersonDisplay(m.content, lang))
        .join(' ');
      const msg = pickLang(lang, {
        en: `Here is what you saved (${memories.length}): ${items}`,
        hi: `आपने यह जानकारी सेव की है (${memories.length}): ${items}`,
        te: `మీరు సేవ్ చేసిన సమాచారం (${memories.length}): ${items}`,
      });
      return {
        handled: true,
        intent,
        replyText: msg,
        spokenText: msg,
        statusTag: 'Memory Retrieved',
        language: lang,
      };
    }

    const matches = searchMemories(rawInput, memories);
    if (matches.length === 0) {
      const msg = pickLang(lang, {
        en: 'That information has not been saved yet. You can say "Remember that..." to save it.',
        hi: 'यह जानकारी अभी सेव नहीं की गई है। इसे सेव करने के लिए "याद रखना..." बोलें।',
        te: 'ఈ సమాచారం ఇంకా సేవ్ చేయబడలేదు. దీనిని సేవ్ చేయడానికి "గుర్తుంచుకో..." అని చెప్పండి.',
      });
      return {
        handled: true,
        intent,
        replyText: msg,
        spokenText: msg,
        statusTag: 'No Memory Found',
        language: lang,
      };
    }

    const best = matches[0].memory;
    const msg = toSecondPersonDisplay(best.content, lang);
    return {
      handled: true,
      intent,
      replyText: msg,
      spokenText: msg,
      statusTag: 'Memory Retrieved',
      language: lang,
    };
  }

  return {
    handled: false,
    intent,
    replyText: '',
    spokenText: '',
    statusTag: '',
    language: lang,
  };
}
