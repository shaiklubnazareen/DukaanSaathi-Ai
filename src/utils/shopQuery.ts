import { Customer, Product, ShopState, VoiceLanguage } from '../types';
import {
  formatDateShort,
  formatINR,
  isSameLocalDay,
  isSameLocalMonth,
  isWithinLastDays,
  roundMoney,
} from './format';
import {
  classifyVoiceIntent,
  detectUtteranceLanguage,
  handleMemoryCommand,
} from './voiceMemory';

export type ShopQueryIntent =
  | 'TODAY_SALES'
  | 'TODAY_CASH'
  | 'TOTAL_OUTSTANDING'
  | 'CUSTOMER_OUTSTANDING'
  | 'TOP_DEBTORS'
  | 'LOW_STOCK'
  | 'PRODUCT_STOCK'
  | 'TODAY_EXPENSES'
  | 'TODAY_PROFIT'
  | 'WEEKLY_REPORT'
  | 'MONTHLY_REPORT'
  | 'CUSTOMER_HISTORY'
  | 'MEMORY_RETRIEVAL'
  | 'CLARIFICATION_NEEDED';

export type TimePeriod = 'today' | 'yesterday' | 'week' | 'month' | 'unspecified';

export interface ShopQueryAnswer {
  id: string;
  intent: ShopQueryIntent;
  question: string;
  normalizedQuery?: string;
  headline: string;
  spokenText: string;
  details: string[];
  matchedTopic: string;
  understood: boolean;
  language: VoiceLanguage;
  timestamp: string;
  rememberedCustomer?: string;
}

function pickLang<T>(lang: VoiceLanguage, map: { en: T; hi: T; te: T }): T {
  if (lang === 'hi-IN') return map.hi;
  if (lang === 'te-IN') return map.te;
  return map.en;
}

function formatRupeeWord(amount: number): string {
  const safe = Number.isFinite(amount) ? roundMoney(amount) : 0;
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: safe % 1 === 0 ? 0 : 2,
  }).format(safe);
}

// Lightweight phonetic transliteration from Devanagari & Telugu scripts to Romanized tokens
// so names and spoken loanwords (e.g. कैश -> kaish, सेल -> sel, रमेश -> ramesh) match reliably.
const INDIC_CHAR_MAP: Record<string, string> = {
  // Devanagari vowels & matras
  अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au',
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au',
  'ं': 'n', 'ँ': 'n', 'ः': 'h', '्': '', '़': '', 'ॉ': 'o', 'ॅ': 'e',
  // Devanagari consonants
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'v',
  श: 'sh', ष: 'sh', स: 's', ह: 'h', ड़: 'r', ढ़: 'rh',
  // Telugu vowels & matras
  అ: 'a', ఆ: 'aa', ఇ: 'i', ఈ: 'ee', ఉ: 'u', ఊ: 'oo', ఎ: 'e', ఏ: 'e', ఐ: 'ai', ఒ: 'o', ఓ: 'o', ఔ: 'au',
  'ా': 'a', 'ి': 'i', 'ీ': 'ee', 'ు': 'u', 'ూ': 'oo', 'ె': 'e', 'ే': 'e', 'ై': 'ai', 'ొ': 'o', 'ో': 'o', 'ౌ': 'au',
  'ం': 'm', '్': '',
  // Telugu consonants
  క: 'k', ఖ: 'kh', గ: 'g', ఘ: 'gh', చ: 'ch', ఛ: 'chh', జ: 'j', ఝ: 'jh',
  ట: 't', ట్ర: 'tr', ఠ: 'th', డ: 'd', ఢ: 'dh', ణ: 'n', త: 't', థ: 'th', ద: 'd', ధ: 'dh', న: 'n',
  ప: 'p', ఫ: 'ph', బ: 'b', భ: 'bh', మ: 'm', య: 'y', ర: 'r', ల: 'l', వ: 'v',
  శ: 'sh', ష: 'sh', స: 's', హ: 'h', ళ: 'l',
};

const CONSONANTS = new Set([
  ...'कखगघचछजझटठडढणतथदधनपफबभमयरलवशषसहड़ढ़',
  ...'కఖగఘచఛజఝటఠడఢణతథదధనపఫబభమయరలవశషసహళ',
]);

const MATRAS_OR_VIRAMA = new Set([
  ...'ािीुूेैोौ्ंँःॉॅ',
  ...'ాిీుూెేైొోౌ్ం',
]);

export function transliterateIndicWord(word: string): string {
  if (!/[\u0900-\u097F\u0C00-\u0C7F]/.test(word)) return word;
  const chars = Array.from(word);
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const mapped = INDIC_CHAR_MAP[ch];
    if (mapped !== undefined) {
      out += mapped;
      // Add inherent 'a' after Indic consonant if not followed by vowel matra, virama, or end-of-word
      if (CONSONANTS.has(ch)) {
        const next = chars[i + 1];
        if (next && !MATRAS_OR_VIRAMA.has(next) && INDIC_CHAR_MAP[next] !== undefined) {
          out += 'a';
        }
      }
    } else if (/[a-z0-9]/i.test(ch)) {
      out += ch.toLowerCase();
    }
  }
  return out;
}

// Explicit multilingual phrase & STT synonym map applied after basic normalization
const INDIC_PHRASE_REPLACEMENTS: [RegExp, string][] = [
  // Hindi Devanagari
  [/आज|आज़/g, ' aaj today '],
  [/कल/g, ' kal yesterday '],
  [/इस\s*महीने|महीने|महीना|मासिक/g, ' month '],
  [/इस\s*हफ्ते|हफ्ते|सप्ताह/g, ' week '],
  [/बिक्री|बेचा|बेची|बेचो|सेल|सैल|साल\s*हुआ|साल\s*हुई|धंधा|बिजनेस|व्यापार/g, ' sale '],
  [/कैश|कॅश|केस|नकद|नगद|रोकड़|रोकड़ा|कलेक्शन|वसूली/g, ' cash '],
  [/पैसे\s*आए|पैसे\s*मिले|रुपये\s*आए|रुपये\s*मिले|मिला|मिली|आया|आए/g, ' received '],
  [/उधार|उधारी|कर्ज/g, ' udhaar '],
  [/बाकी|बकाया/g, ' baaki '],
  [/किसका|किस\s*पर|किस\s*ग्राहक|किस\s*कस्टमर|किसने/g, ' who '],
  [/सबसे\s*ज्यादा|ज्यादातर|ज्यादा|अधिक/g, ' most highest '],
  [/ग्राहक|कस्टमर/g, ' customer '],
  [/हिसाब|खाता|लेनदेन|इतिहास|हिस्ट्री/g, ' history '],
  [/स्टॉक|सामान|माल|आइटम|प्रोडक्ट/g, ' stock '],
  [/बचा|बची|बचे|उपलब्ध/g, ' remaining '],
  [/कम|खत्म|शॉर्ट|घट/g, ' low '],
  [/कौन\s*सा|कौनसा|कौन\s*सी|कौनसी/g, ' which '],
  [/खर्च|खर्चा|खर्चे|लागत/g, ' expense '],
  [/मुनाफा|कमाई|फायदा|लाभ|प्रॉफिट/g, ' profit '],
  [/चावल/g, ' rice '],
  [/चीनी|शक्कर/g, ' sugar '],
  [/तेल/g, ' oil '],
  [/चाय|चायपत्ती/g, ' tea '],
  [/साबुन/g, ' soap '],
  [/दूध/g, ' milk '],
  [/बिस्कुट|बिस्किट/g, ' biscuits '],
  [/बताओ|बताइए|दिखाओ|बोलो|कितना|कितनी|कितने|हुआ|हुई|हुए|है|हैं|का|की|के|में|पर/g, ' '],
  // Telugu script
  [/ఈ\s*రోజు|నేడు/g, ' today '],
  [/నిన్న/g, ' yesterday '],
  [/ఈ\s*నెల|నెల/g, ' month '],
  [/ఈ\s*వారం|వారం/g, ' week '],
  [/అమ్మకాలు|అమ్మకం|సేల్/g, ' sale '],
  [/క్యాష్|నగదు|డబ్బులు\s*వచ్చాయి/g, ' cash received '],
  [/అప్పు|బాకీ/g, ' udhaar '],
  [/ఎవరికి|ఎవరి\s*దగ్గర/g, ' who '],
  [/ఎక్కువ/g, ' most highest '],
  [/స్టాక్|సరుకు/g, ' stock '],
  [/తక్కువ/g, ' low '],
  [/మిగిలింది|ఉంది/g, ' remaining '],
  [/ఖర్చు|ఖర్చులు/g, ' expense '],
  [/లాభం/g, ' profit '],
  [/బియ్యం/g, ' rice '],
  [/చక్కెర|పంచదార/g, ' sugar '],
  [/నూనె/g, ' oil '],
  [/పాలు/g, ' milk '],
  [/సబ్బు/g, ' soap '],
];

const TOKEN_NORMALIZATIONS: Record<string, string> = {
  // Sales variants & STT mistakes
  sales: 'sale',
  sail: 'sale',
  sael: 'sale',
  sel: 'sale',
  sell: 'sale',
  sold: 'sale',
  bikri: 'sale',
  bikree: 'sale',
  becha: 'sale',
  bechi: 'sale',
  ammu: 'sale',
  ammakam: 'sale',
  ammakalu: 'sale',
  business: 'sale',
  turnover: 'sale',
  // Cash variants & STT mistakes
  kash: 'cash',
  caish: 'cash',
  cas: 'cash',
  kaish: 'cash',
  nakad: 'cash',
  nagad: 'cash',
  rokham: 'cash',
  collection: 'cash',
  collect: 'cash',
  collected: 'cash',
  mila: 'received',
  mili: 'received',
  mile: 'received',
  aaya: 'received',
  aaye: 'received',
  vachindi: 'received',
  vachayi: 'received',
  paise: 'money',
  paisa: 'money',
  rupaye: 'money',
  rupayalu: 'money',
  // Udhaar variants
  udhar: 'udhaar',
  udhari: 'udhaar',
  udhaari: 'udhaar',
  udhaar: 'udhaar',
  baaki: 'udhaar',
  baki: 'udhaar',
  baakee: 'udhaar',
  appu: 'udhaar',
  credit: 'udhaar',
  owe: 'udhaar',
  owes: 'udhaar',
  outstanding: 'udhaar',
  pending: 'udhaar',
  due: 'udhaar',
  // Who / Highest
  kiska: 'who',
  kiski: 'who',
  kiske: 'who',
  kis: 'who',
  kaun: 'who',
  evaru: 'who',
  evari: 'who',
  zyada: 'highest',
  jyada: 'highest',
  sabse: 'most',
  maximum: 'highest',
  max: 'highest',
  top: 'highest',
  ekkuva: 'highest',
  // Stock & Low Stock
  samaan: 'stock',
  saman: 'stock',
  maal: 'stock',
  inventory: 'stock',
  items: 'stock',
  products: 'stock',
  saruku: 'stock',
  bacha: 'remaining',
  bachi: 'remaining',
  bache: 'remaining',
  migilindi: 'remaining',
  left: 'remaining',
  available: 'remaining',
  kam: 'low',
  takkuva: 'low',
  short: 'low',
  shortage: 'low',
  khatam: 'low',
  running: 'low',
  kaunsa: 'which',
  konsa: 'which',
  kaunsi: 'which',
  // Expenses
  kharch: 'expense',
  kharcha: 'expense',
  kharche: 'expense',
  kharchu: 'expense',
  kharchulu: 'expense',
  expenses: 'expense',
  expens: 'expense',
  spend: 'expense',
  spent: 'expense',
  // Profit
  kamai: 'profit',
  munafa: 'profit',
  fayda: 'profit',
  laabham: 'profit',
  margin: 'profit',
  // History
  khata: 'history',
  hisaab: 'history',
  hisab: 'history',
  transactions: 'history',
  transaction: 'history',
  ledger: 'history',
  // Time
  aaj: 'today',
  kal: 'yesterday',
  ninna: 'yesterday',
  mahine: 'month',
  mahina: 'month',
  monthly: 'month',
  nela: 'month',
  hafte: 'week',
  hafta: 'week',
  weekly: 'week',
  vaaram: 'week',
  // Products Hinglish/Tenglish
  chawal: 'rice',
  chaval: 'rice',
  biyyam: 'rice',
  cheeni: 'sugar',
  chini: 'sugar',
  shakkar: 'sugar',
  panchadara: 'sugar',
  chakkera: 'sugar',
  tel: 'oil',
  nune: 'oil',
  chai: 'tea',
  sabun: 'soap',
  sabbu: 'soap',
  doodh: 'milk',
  paalu: 'milk',
  palu: 'milk',
  biscuit: 'biscuits',
};

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

function fuzzyLookupToken(token: string, vocabulary: string[]): string | null {
  if (vocabulary.includes(token)) return token;
  if (token.length < 3) return null;
  const maxDist = token.length >= 6 ? 2 : 1;
  let best: string | null = null;
  let bestDist = maxDist + 1;
  for (const cand of vocabulary) {
    if (Math.abs(cand.length - token.length) > maxDist) continue;
    const d = levenshtein(token, cand);
    if (d < bestDist) {
      bestDist = d;
      best = cand;
    }
  }
  return best;
}

export interface NormalizedQuery {
  raw: string;
  canonicalText: string;
  tokens: string[];
  timePeriod: TimePeriod;
}

const FUZZY_VOCAB = [
  'sale',
  'cash',
  'received',
  'udhaar',
  'stock',
  'remaining',
  'low',
  'expense',
  'profit',
  'history',
  'today',
  'yesterday',
  'week',
  'month',
  'highest',
  'customer',
];

export function normalizeShopQuery(raw: string): NormalizedQuery {
  let working = raw
    .trim()
    .toLowerCase()
    .replace(/[?!.,।'"()\-–—:;/\\]+/g, ' ')
    .replace(/\s+/g, ' ');

  // Context-aware STT mistake fix: "aaj kitna saal hua" / "kitna saal" -> sale
  working = working
    .replace(/\b(aaj|kitna|kitni|total|today)\s+saal\b/g, '$1 sale')
    .replace(/\bsaal\s+(hua|hui|huva|hai|kitna)\b/g, 'sale $1');

  for (const [pattern, replacement] of INDIC_PHRASE_REPLACEMENTS) {
    working = working.replace(pattern, replacement);
  }

  // Transliterate any remaining Devanagari or Telugu words (like customer names रमेश -> ramesh)
  const rawParts = working.split(/\s+/).filter(Boolean);
  const tokens: string[] = [];

  for (const part of rawParts) {
    const roman = transliterateIndicWord(part).toLowerCase();
    if (!roman) continue;
    const mapped = TOKEN_NORMALIZATIONS[roman];
    if (mapped) {
      tokens.push(mapped);
      continue;
    }
    const fuzzy = fuzzyLookupToken(roman, FUZZY_VOCAB);
    tokens.push(fuzzy || roman);
  }

  let timePeriod: TimePeriod = 'unspecified';
  if (tokens.includes('yesterday')) timePeriod = 'yesterday';
  else if (tokens.includes('week')) timePeriod = 'week';
  else if (tokens.includes('month')) timePeriod = 'month';
  else if (tokens.includes('today')) timePeriod = 'today';

  return {
    raw,
    canonicalText: tokens.join(' '),
    tokens,
    timePeriod,
  };
}

const NON_ENTITY_WORDS = new Set([
  'aaj', 'kal', 'today', 'yesterday', 'week', 'month', 'ninna', 'nela', 'vaaram',
  'sale', 'sales', 'cash', 'received', 'udhaar', 'stock', 'remaining', 'low',
  'expense', 'profit', 'history', 'customer', 'highest', 'most', 'which', 'what',
  'who', 'how', 'much', 'many', 'money', 'report', 'summary', 'total', 'balance',
  'hai', 'hain', 'hua', 'hui', 'hue', 'ho', 'tha', 'the', 'thi', 'is', 'are', 'was',
  'for', 'par', 'mein', 'me', 'ko', 'ka', 'ki', 'ke', 'se', 'pe', 'kya', 'kitna',
  'kitni', 'kitne', 'batao', 'bataiye', 'dikhao', 'bol', 'bolo', 'show', 'tell',
  'give', 'did', 'you', 'your', 'our', 'all', 'any', 'emi', 'entha', 'undi',
  'unnayi', 'ayindi', 'daggara', 'gurinchi', 'roju', 'nenu', 'meeru', 'naa', 'maa',
]);

function foldIndicVowels(s: string): string {
  return s.replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/aa/g, 'a');
}

function detectCustomerFromTokens(
  tokens: string[],
  customers: Customer[],
  lastCustomerName?: string | null
): Customer | null {
  for (const cust of customers) {
    const custLower = cust.name.toLowerCase();
    const custFolded = foldIndicVowels(custLower);
    if (tokens.some((t) => t === custLower || foldIndicVowels(t) === custFolded)) {
      return cust;
    }
    const maxDist = custLower.length >= 6 ? 2 : 1;
    if (
      tokens.some((t) => {
        if (NON_ENTITY_WORDS.has(t) || t.length < 4) return false;
        const tf = foldIndicVowels(t);
        return levenshtein(t, custLower) <= maxDist || levenshtein(tf, custFolded) <= maxDist;
      })
    ) {
      return cust;
    }
  }

  if (
    lastCustomerName &&
    tokens.some((t) => ['his', 'her', 'him', 'unka', 'uski', 'uske', 'athani', 'ame'].includes(t))
  ) {
    return customers.find((c) => c.name.toLowerCase() === lastCustomerName.toLowerCase()) || null;
  }
  return null;
}

function detectProductFromTokens(tokens: string[], products: Product[]): Product | null {
  for (const prod of products) {
    const candidates = [prod.name.toLowerCase(), ...prod.aliases.map((a) => a.toLowerCase())];
    for (const cand of candidates) {
      const candWords = cand.split(/\s+/);
      if (
        candWords.every((cw) =>
          tokens.some((t) => t === cw || foldIndicVowels(t) === foldIndicVowels(cw))
        )
      ) {
        return prod;
      }
      if (candWords.length === 1 && candWords[0].length >= 4) {
        const target = candWords[0];
        const targetFolded = foldIndicVowels(target);
        const maxDist = target.length >= 6 ? 2 : 1;
        if (
          tokens.some((t) => {
            if (NON_ENTITY_WORDS.has(t) || t.length < 4) return false;
            const tf = foldIndicVowels(t);
            return levenshtein(t, target) <= maxDist || levenshtein(tf, targetFolded) <= maxDist;
          })
        ) {
          return prod;
        }
      }
    }
  }
  return null;
}

function isTargetDay(iso: string, period: TimePeriod): boolean {
  if (period === 'yesterday') {
    const yest = new Date();
    yest.setDate(yest.getDate() - 1);
    return isSameLocalDay(iso, yest);
  }
  if (period === 'week') return isWithinLastDays(iso, 7);
  if (period === 'month') return isSameLocalMonth(iso);
  return isSameLocalDay(iso);
}

function periodLabel(period: TimePeriod, lang: VoiceLanguage): string {
  if (period === 'yesterday') {
    return pickLang(lang, { en: 'Yesterday', hi: 'Kal', te: 'Ninna' });
  }
  if (period === 'week') {
    return pickLang(lang, { en: 'Last 7 days', hi: 'Pichle 7 din', te: 'Gata 7 rojulu' });
  }
  if (period === 'month') {
    return pickLang(lang, { en: 'This month', hi: 'Is mahine', te: 'Ee nela' });
  }
  return pickLang(lang, { en: 'Today', hi: 'Aaj', te: 'Ee roju' });
}

export function detectQueryIntent(
  norm: NormalizedQuery,
  customer: Customer | null,
  product: Product | null
): ShopQueryIntent {
  const t = new Set(norm.tokens);
  const has = (...words: string[]) => words.some((w) => t.has(w));

  const scores: Record<ShopQueryIntent, number> = {
    TODAY_SALES: 0,
    TODAY_CASH: 0,
    TOTAL_OUTSTANDING: 0,
    CUSTOMER_OUTSTANDING: 0,
    TOP_DEBTORS: 0,
    LOW_STOCK: 0,
    PRODUCT_STOCK: 0,
    TODAY_EXPENSES: 0,
    TODAY_PROFIT: 0,
    WEEKLY_REPORT: 0,
    MONTHLY_REPORT: 0,
    CUSTOMER_HISTORY: 0,
    MEMORY_RETRIEVAL: 0,
    CLARIFICATION_NEEDED: 0,
  };

  // Cash signals (kept strictly separate from total sales!)
  if (has('cash')) scores.TODAY_CASH += 6;
  if (has('received') && has('money', 'cash')) scores.TODAY_CASH += 5;
  else if (has('received') && !has('sale', 'udhaar', 'expense', 'profit')) scores.TODAY_CASH += 4;
  if (norm.timePeriod === 'today' && has('cash')) scores.TODAY_CASH += 2;

  // Sales signals
  if (has('sale')) scores.TODAY_SALES += 6;
  if (norm.timePeriod === 'today' && has('sale')) scores.TODAY_SALES += 2;

  // Weekly / Monthly report signals
  if (norm.timePeriod === 'week' && (has('sale', 'report', 'summary') || (!has('expense', 'profit', 'cash', 'udhaar')))) {
    scores.WEEKLY_REPORT += 8;
  }
  if (norm.timePeriod === 'month' && (has('sale', 'report', 'summary') || (!has('expense', 'profit', 'cash', 'udhaar')))) {
    scores.MONTHLY_REPORT += 8;
  }

  // Expenses signals
  if (has('expense')) scores.TODAY_EXPENSES += 7;
  if (has('expense') && has('money')) scores.TODAY_EXPENSES += 2;

  // Profit signals
  if (has('profit')) scores.TODAY_PROFIT += 7;

  // Udhaar / Customer signals
  if (has('history')) {
    scores.CUSTOMER_HISTORY += 7;
    if (customer) scores.CUSTOMER_HISTORY += 4;
  }
  if (has('who', 'which') && has('most', 'highest') && has('udhaar', 'customer')) {
    scores.TOP_DEBTORS += 9;
  } else if (has('most', 'highest') && has('udhaar')) {
    scores.TOP_DEBTORS += 8;
  } else if (has('who') && has('udhaar')) {
    scores.TOP_DEBTORS += 7;
  }

  if (customer && !has('history')) {
    scores.CUSTOMER_OUTSTANDING += 6;
    if (has('udhaar', 'balance', 'kitna', 'due')) scores.CUSTOMER_OUTSTANDING += 3;
  }

  if (has('udhaar') && !customer) {
    scores.TOTAL_OUTSTANDING += 6;
  }

  // Inventory / Stock signals
  if (has('low') && has('stock', 'which', 'what', 'running')) {
    scores.LOW_STOCK += 8;
  } else if (has('which') && has('low')) {
    scores.LOW_STOCK += 7;
  } else if (has('low')) {
    scores.LOW_STOCK += 5;
  }

  if (product) {
    scores.PRODUCT_STOCK += 7;
    if (has('stock', 'remaining', 'kitna', 'kitni', 'how')) scores.PRODUCT_STOCK += 2;
  } else if (has('stock') && !has('low')) {
    scores.LOW_STOCK += 5; // General "kitna stock hai" shows stock overview & low-stock items
  }

  // Pick highest scoring intent
  let bestIntent: ShopQueryIntent = 'CLARIFICATION_NEEDED';
  let bestScore = 0;

  for (const [intent, score] of Object.entries(scores) as [ShopQueryIntent, number][]) {
    if (intent === 'CLARIFICATION_NEEDED') continue;
    if (score > bestScore) {
      bestScore = score;
      bestIntent = intent;
    }
  }

  return bestScore >= 4 ? bestIntent : 'CLARIFICATION_NEEDED';
}

export function answerShopQuestion(
  question: string,
  state: ShopState,
  language: VoiceLanguage = 'en-IN',
  lastCustomerName?: string | null
): ShopQueryAnswer {
  const q = question.trim();
  const timestamp = new Date().toISOString();
  const id = `qa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  if (!q) {
    const msg = pickLang(language, {
      en: 'Please ask a question about your sales, cash, udhaar, stock, or expenses.',
      hi: 'Kripya sales, cash, udhaar, stock ya kharche ke baare mein sawaal poochein.',
      te: 'Dayachesi sales, cash, appu, stock leda kharchula gurinchi prasna adagandi.',
    });
    return {
      id,
      intent: 'CLARIFICATION_NEEDED',
      question: q,
      headline: msg,
      spokenText: msg,
      details: [],
      matchedTopic: 'Prompt',
      understood: false,
      language,
      timestamp,
    };
  }

  const effectiveLang = detectUtteranceLanguage(q, language);

  // Check Voice Memory Store retrieval first if the question targets saved shop memories
  const topIntent = classifyVoiceIntent(q, state);
  if (topIntent === 'RETRIEVE_MEMORY') {
    const memRes = handleMemoryCommand(q, effectiveLang, state);
    if (memRes.handled) {
      const found = memRes.statusTag !== 'No Memory Found' && memRes.statusTag !== 'Memory Lookup';
      return {
        id,
        intent: 'MEMORY_RETRIEVAL',
        question: q,
        headline: memRes.replyText,
        spokenText: memRes.spokenText,
        details: (state.memories || []).slice(0, 4).map((m) => `Saved: ${m.content}`),
        matchedTopic: memRes.statusTag,
        understood: found || (state.memories || []).length === 0,
        language: effectiveLang,
        timestamp,
      };
    }
  }

  const norm = normalizeShopQuery(q);
  const customer = detectCustomerFromTokens(norm.tokens, state.customers, lastCustomerName);
  const product = detectProductFromTokens(norm.tokens, state.products);
  const intent = detectQueryIntent(norm, customer, product);
  const pLabel = periodLabel(norm.timePeriod, language);

  if (intent === 'TODAY_SALES') {
    const period: TimePeriod = norm.timePeriod === 'unspecified' ? 'today' : norm.timePeriod;
    const scoped = state.sales.filter((s) => s.confirmed && isTargetDay(s.date, period));
    const total = roundMoney(scoped.reduce((sum, s) => sum + s.totalAmount, 0));
    const cash = roundMoney(scoped.reduce((sum, s) => sum + s.cashPaid, 0));
    const udhaar = roundMoney(scoped.reduce((sum, s) => sum + s.udhaarAmount, 0));

    const headline = pickLang(language, {
      en: `${pLabel}'s total sales are ${formatINR(total)} from ${scoped.length} confirmed bill(s).`,
      hi: `${pLabel} aapki total sales ${formatRupeeWord(total)} rupaye hain (${scoped.length} bills).`,
      te: `${pLabel} mee motham sales ${formatRupeeWord(total)} rupayalu (${scoped.length} bills).`,
    });

    return {
      id,
      intent,
      question: q,
      normalizedQuery: norm.canonicalText,
      headline,
      spokenText: headline,
      details: [
        `Confirmed bills: ${scoped.length}`,
        `Cash received from sales: ${formatINR(cash)}`,
        `Udhaar credit given: ${formatINR(udhaar)}`,
      ],
      matchedTopic: `${pLabel} Sales`,
      understood: true,
      language,
      timestamp,
    };
  }

  if (intent === 'TODAY_CASH') {
    const period: TimePeriod = norm.timePeriod === 'unspecified' ? 'today' : norm.timePeriod;
    const salesCash = roundMoney(
      state.sales
        .filter((s) => s.confirmed && isTargetDay(s.date, period))
        .reduce((sum, s) => sum + s.cashPaid, 0)
    );
    const repaymentsCash = roundMoney(
      state.repayments
        .filter((r) => r.confirmed && isTargetDay(r.date, period))
        .reduce((sum, r) => sum + r.amount, 0)
    );
    const totalCash = roundMoney(salesCash + repaymentsCash);

    const headline = pickLang(language, {
      en: `${pLabel} you collected ${formatINR(totalCash)} in cash/UPI.`,
      hi: `${pLabel} aapne ${formatRupeeWord(totalCash)} rupaye cash collect kiye.`,
      te: `${pLabel} meeru ${formatRupeeWord(totalCash)} rupayalu cash collect chesaru.`,
    });

    return {
      id,
      intent,
      question: q,
      normalizedQuery: norm.canonicalText,
      headline,
      spokenText: headline,
      details: [
        `Cash from sales: ${formatINR(salesCash)}`,
        `Cash from udhaar repayments: ${formatINR(repaymentsCash)}`,
        'Outstanding udhaar is excluded from cash collected.',
      ],
      matchedTopic: `${pLabel} Cash Collected`,
      understood: true,
      language,
      timestamp,
    };
  }

  if (intent === 'TOP_DEBTORS') {
    const debtors = [...state.customers]
      .filter((c) => c.outstandingUdhaar > 0)
      .sort((a, b) => b.outstandingUdhaar - a.outstandingUdhaar);

    if (debtors.length === 0) {
      const msg = pickLang(language, {
        en: 'No customer has any outstanding udhaar right now.',
        hi: 'Abhi kisi bhi customer par koi udhaar baaki nahi hai.',
        te: 'Prastutam evari daggara appu baaki ledu.',
      });
      return {
        id,
        intent,
        question: q,
        normalizedQuery: norm.canonicalText,
        headline: msg,
        spokenText: msg,
        details: ['All customer balances are ₹0.'],
        matchedTopic: 'Top Debtors',
        understood: true,
        language,
        timestamp,
      };
    }

    const top = debtors[0];
    const headline = pickLang(language, {
      en: `${top.name} owes you the most: ${formatINR(top.outstandingUdhaar)}.`,
      hi: `Sabse zyada udhaar ${top.name} par hai, ${formatRupeeWord(top.outstandingUdhaar)} rupaye.`,
      te: `Andarikante ekkuva appu ${top.name} daggara ${formatRupeeWord(top.outstandingUdhaar)} rupayalu undi.`,
    });

    return {
      id,
      intent,
      question: q,
      normalizedQuery: norm.canonicalText,
      headline,
      spokenText: headline,
      details: debtors
        .slice(0, 5)
        .map((c, idx) => `${idx + 1}. ${c.name}: ${formatINR(c.outstandingUdhaar)}`),
      matchedTopic: 'Top Debtors',
      understood: true,
      language,
      timestamp,
      rememberedCustomer: top.name,
    };
  }

  if (intent === 'CUSTOMER_OUTSTANDING' && customer) {
    const custSales = state.sales.filter((s) => s.customerId === customer.id && s.confirmed);
    const custRepays = state.repayments.filter(
      (r) => r.customerId === customer.id && r.confirmed
    );
    const headline = pickLang(language, {
      en: `${customer.name}'s outstanding udhaar is ${formatINR(customer.outstandingUdhaar)}.`,
      hi: `${customer.name} ka outstanding udhaar ${formatRupeeWord(customer.outstandingUdhaar)} rupaye hai.`,
      te: `${customer.name} daggara ${formatRupeeWord(customer.outstandingUdhaar)} rupayalu appu baaki undi.`,
    });

    return {
      id,
      intent,
      question: q,
      normalizedQuery: norm.canonicalText,
      headline,
      spokenText: headline,
      details: [
        `Confirmed sales to ${customer.name}: ${custSales.length}`,
        `Repayments recorded: ${custRepays.length} (${formatINR(
          custRepays.reduce((s, r) => s + r.amount, 0)
        )})`,
      ],
      matchedTopic: 'Customer Balance',
      understood: true,
      language,
      timestamp,
      rememberedCustomer: customer.name,
    };
  }

  if (intent === 'TOTAL_OUTSTANDING') {
    const totalOutstanding = roundMoney(
      state.customers.reduce((sum, c) => sum + c.outstandingUdhaar, 0)
    );
    const activeDebtors = state.customers.filter((c) => c.outstandingUdhaar > 0);
    const todayUdhaarGiven = roundMoney(
      state.sales
        .filter((s) => s.confirmed && isSameLocalDay(s.date))
        .reduce((sum, s) => sum + s.udhaarAmount, 0)
    );

    const headline = pickLang(language, {
      en: `Total outstanding udhaar is ${formatINR(totalOutstanding)} across ${activeDebtors.length} customer(s).`,
      hi: `Kul ${activeDebtors.length} customers par ${formatRupeeWord(totalOutstanding)} rupaye udhaar baaki hai.`,
      te: `Motham ${activeDebtors.length} mandi customers daggara ${formatRupeeWord(totalOutstanding)} rupayalu appu baaki undi.`,
    });

    return {
      id,
      intent,
      question: q,
      normalizedQuery: norm.canonicalText,
      headline,
      spokenText: headline,
      details: [
        `Udhaar given today: ${formatINR(todayUdhaarGiven)}`,
        ...activeDebtors
          .sort((a, b) => b.outstandingUdhaar - a.outstandingUdhaar)
          .map((c) => `${c.name}: ${formatINR(c.outstandingUdhaar)}`),
      ],
      matchedTopic: 'Total Outstanding Udhaar',
      understood: true,
      language,
      timestamp,
    };
  }

  if (intent === 'CUSTOMER_HISTORY') {
    if (customer) {
      const custSales = state.sales.filter((s) => s.customerId === customer.id && s.confirmed);
      const custRepays = state.repayments.filter(
        (r) => r.customerId === customer.id && r.confirmed
      );
      const totalRepaid = roundMoney(custRepays.reduce((s, r) => s + r.amount, 0));
      const lastSale = custSales[0];

      const headline = pickLang(language, {
        en: `${customer.name} has ${custSales.length} bill(s) and ${custRepays.length} repayment(s). Current balance is ${formatINR(customer.outstandingUdhaar)}.`,
        hi: `${customer.name} ke ${custSales.length} bills aur ${custRepays.length} payments recorded hain. Abhi ${formatRupeeWord(customer.outstandingUdhaar)} rupaye udhaar baaki hai.`,
        te: `${customer.name} ki ${custSales.length} bills mariyu ${custRepays.length} payments unnayi. Prastutam ${formatRupeeWord(customer.outstandingUdhaar)} rupayalu baaki undi.`,
      });

      return {
        id,
        intent,
        question: q,
        normalizedQuery: norm.canonicalText,
        headline,
        spokenText: headline,
        details: [
          `Outstanding udhaar: ${formatINR(customer.outstandingUdhaar)}`,
          `Total repayments received: ${formatINR(totalRepaid)}`,
          ...(lastSale
            ? [
                `Latest bill: ${lastSale.invoiceNumber} (${formatINR(lastSale.totalAmount)}) on ${formatDateShort(lastSale.date)}`,
              ]
            : []),
        ],
        matchedTopic: 'Customer History',
        understood: true,
        language,
        timestamp,
        rememberedCustomer: customer.name,
      };
    }

    const summary = state.customers.map(
      (c) =>
        `${c.name}: ${state.sales.filter((s) => s.customerId === c.id).length} bill(s), udhaar ${formatINR(c.outstandingUdhaar)}`
    );
    const headline = pickLang(language, {
      en: `Showing transaction summary for ${state.customers.length} customers.`,
      hi: `${state.customers.length} customers ka hisaab dikhaya gaya hai.`,
      te: `${state.customers.length} mandi customers vivaralu chupistunnanu.`,
    });
    return {
      id,
      intent,
      question: q,
      normalizedQuery: norm.canonicalText,
      headline,
      spokenText: headline,
      details: summary,
      matchedTopic: 'Customer History',
      understood: true,
      language,
      timestamp,
    };
  }

  if (intent === 'PRODUCT_STOCK' && product) {
    const isLow = product.stock <= product.lowStockThreshold;
    const headline = pickLang(language, {
      en: `${product.name} has ${product.stock} ${product.unit} left in stock${isLow ? ' (Low Stock)' : ''}.`,
      hi: `Aapke paas ${product.name} ka ${product.stock} ${product.unit} stock bacha hai${isLow ? ' (Stock kam hai)' : ''}.`,
      te: `Mee daggara ${product.name} stock ${product.stock} ${product.unit} undi${isLow ? ' (Stock takkuva)' : ''}.`,
    });
    return {
      id,
      intent,
      question: q,
      normalizedQuery: norm.canonicalText,
      headline,
      spokenText: headline,
      details: [
        `Selling price: ${formatINR(product.sellingPrice)} per ${product.unit}`,
        `Purchase cost: ${formatINR(product.purchasePrice)} per ${product.unit}`,
        `Low-stock threshold: ${product.lowStockThreshold} ${product.unit}`,
      ],
      matchedTopic: 'Product Stock',
      understood: true,
      language,
      timestamp,
    };
  }

  if (intent === 'LOW_STOCK') {
    const isGeneralStockAsk = norm.tokens.includes('stock') && !norm.tokens.includes('low');
    const lowProducts = state.products.filter((p) => p.stock <= p.lowStockThreshold);

    if (isGeneralStockAsk) {
      const headline = pickLang(language, {
        en: `You have ${state.products.length} products in inventory; ${lowProducts.length} product(s) are low in stock.`,
        hi: `Aapke inventory mein ${state.products.length} products hain, jinmein se ${lowProducts.length} kam stock mein hain.`,
        te: `Mee inventory lo ${state.products.length} products unnayi; andulo ${lowProducts.length} takkuva stock lo unnayi.`,
      });
      return {
        id,
        intent,
        question: q,
        normalizedQuery: norm.canonicalText,
        headline,
        spokenText: headline,
        details: state.products.map(
          (p) =>
            `${p.name}: ${p.stock} ${p.unit}${p.stock <= p.lowStockThreshold ? ' (Low)' : ''}`
        ),
        matchedTopic: 'Inventory Overview',
        understood: true,
        language,
        timestamp,
      };
    }

    if (lowProducts.length === 0) {
      const msg = pickLang(language, {
        en: 'All products are sufficiently stocked right now.',
        hi: 'Abhi sabhi products ka stock sahi hai. Koi item kam nahi hai.',
        te: 'Prastutam anni products stock lo unnayi. Takkuva stock emi ledu.',
      });
      return {
        id,
        intent,
        question: q,
        normalizedQuery: norm.canonicalText,
        headline: msg,
        spokenText: msg,
        details: [`Checked ${state.products.length} products.`],
        matchedTopic: 'Low Stock',
        understood: true,
        language,
        timestamp,
      };
    }

    const namesHi = lowProducts.map((p) => p.name).join(' aur ');
    const namesTe = lowProducts.map((p) => p.name).join(' mariyu ');
    const namesEn = lowProducts.map((p) => p.name).join(', ');
    const headline = pickLang(language, {
      en: `${lowProducts.length} product(s) are low in stock: ${namesEn}.`,
      hi: `${namesHi} ka stock low hai.`,
      te: `${namesTe} stock takkuvaga undi.`,
    });

    return {
      id,
      intent,
      question: q,
      normalizedQuery: norm.canonicalText,
      headline,
      spokenText: headline,
      details: lowProducts.map(
        (p) => `${p.name}: ${p.stock} ${p.unit} left (threshold: ${p.lowStockThreshold} ${p.unit})`
      ),
      matchedTopic: 'Low Stock',
      understood: true,
      language,
      timestamp,
    };
  }

  if (intent === 'TODAY_EXPENSES') {
    const period: TimePeriod = norm.timePeriod === 'unspecified' ? 'today' : norm.timePeriod;
    const matching = state.expenses.filter((e) => e.confirmed && isTargetDay(e.date, period));
    const total = roundMoney(matching.reduce((sum, e) => sum + e.amount, 0));

    const headline = pickLang(language, {
      en: `${pLabel}'s confirmed expenses total ${formatINR(total)}.`,
      hi: `${pLabel} kul ${formatRupeeWord(total)} rupaye kharch hue hain.`,
      te: `${pLabel} motham kharchu ${formatRupeeWord(total)} rupayalu ayindi.`,
    });

    return {
      id,
      intent,
      question: q,
      normalizedQuery: norm.canonicalText,
      headline,
      spokenText: headline,
      details:
        matching.length > 0
          ? matching.map((e) => `${e.category}: ${formatINR(e.amount)} (${e.notes})`)
          : [`No confirmed expenses recorded for ${pLabel.toLowerCase()}.`],
      matchedTopic: `${pLabel} Expenses`,
      understood: true,
      language,
      timestamp,
    };
  }

  if (intent === 'TODAY_PROFIT') {
    const period: TimePeriod = norm.timePeriod === 'unspecified' ? 'today' : norm.timePeriod;
    const scopedSales = state.sales.filter((s) => s.confirmed && isTargetDay(s.date, period));
    const revenue = roundMoney(scopedSales.reduce((s, x) => s + x.totalAmount, 0));
    const cogs = roundMoney(
      scopedSales.reduce(
        (s, sale) =>
          s +
          sale.items.reduce((isum, item) => isum + item.quantity * item.purchaseCostPerUnit, 0),
        0
      )
    );
    const scopedExpenses = roundMoney(
      state.expenses
        .filter((e) => e.confirmed && isTargetDay(e.date, period))
        .reduce((s, e) => s + e.amount, 0)
    );
    const estProfit = roundMoney(revenue - cogs - scopedExpenses);

    const headline = pickLang(language, {
      en: `${pLabel}'s estimated net profit is ${formatINR(estProfit)}.`,
      hi: `${pLabel} aapka estimated profit ${formatRupeeWord(estProfit)} rupaye hua hai.`,
      te: `${pLabel} andaju laabham ${formatRupeeWord(estProfit)} rupayalu.`,
    });

    return {
      id,
      intent,
      question: q,
      normalizedQuery: norm.canonicalText,
      headline,
      spokenText: headline,
      details: [
        `Sales revenue: ${formatINR(revenue)}`,
        `Estimated cost of goods sold: ${formatINR(cogs)}`,
        `Confirmed expenses: ${formatINR(scopedExpenses)}`,
      ],
      matchedTopic: `${pLabel} Profit`,
      understood: true,
      language,
      timestamp,
    };
  }

  if (intent === 'WEEKLY_REPORT') {
    const weekSales = state.sales.filter((s) => s.confirmed && isWithinLastDays(s.date, 7));
    const total = roundMoney(weekSales.reduce((s, x) => s + x.totalAmount, 0));
    const headline = pickLang(language, {
      en: `Sales in the last 7 days total ${formatINR(total)} across ${weekSales.length} bill(s).`,
      hi: `Pichle 7 din mein kul sales ${formatRupeeWord(total)} rupaye hain.`,
      te: `Gata 7 rojullo motham sales ${formatRupeeWord(total)} rupayalu.`,
    });
    return {
      id,
      intent,
      question: q,
      normalizedQuery: norm.canonicalText,
      headline,
      spokenText: headline,
      details: [
        `Cash received from sales: ${formatINR(weekSales.reduce((s, x) => s + x.cashPaid, 0))}`,
        `Udhaar given: ${formatINR(weekSales.reduce((s, x) => s + x.udhaarAmount, 0))}`,
      ],
      matchedTopic: 'Weekly Report',
      understood: true,
      language,
      timestamp,
    };
  }

  if (intent === 'MONTHLY_REPORT') {
    const monthSales = state.sales.filter((s) => s.confirmed && isSameLocalMonth(s.date));
    const total = roundMoney(monthSales.reduce((s, x) => s + x.totalAmount, 0));
    const headline = pickLang(language, {
      en: `This month's sales total ${formatINR(total)} across ${monthSales.length} bill(s).`,
      hi: `Is mahine ki total sales ${formatRupeeWord(total)} rupaye hain.`,
      te: `Ee nela motham sales ${formatRupeeWord(total)} rupayalu.`,
    });
    return {
      id,
      intent,
      question: q,
      normalizedQuery: norm.canonicalText,
      headline,
      spokenText: headline,
      details: [
        `Confirmed bills: ${monthSales.length}`,
        `Cash received from sales: ${formatINR(monthSales.reduce((s, x) => s + x.cashPaid, 0))}`,
        `Udhaar given: ${formatINR(monthSales.reduce((s, x) => s + x.udhaarAmount, 0))}`,
      ],
      matchedTopic: 'Monthly Report',
      understood: true,
      language,
      timestamp,
    };
  }

  // Still unclear after normalization + fuzzy matching -> ask specific clarification
  const hasTimeHint = norm.timePeriod !== 'unspecified';
  const clarificationMsg = hasTimeHint
    ? pickLang(language, {
        en: `For ${pLabel.toLowerCase()}, would you like to know total sales, cash collected, expenses, or profit?`,
        hi: `${pLabel} ke liye kya jaanna chahte hain: total sales, cash collection, kharcha, ya profit?`,
        te: `${pLabel} kosam em telusukovali: total sales, cash collection, kharchu leda laabham?`,
      })
    : pickLang(language, {
        en: 'Are you asking about today’s sales, cash collected, customer udhaar, product stock, or shop expenses?',
        hi: 'Kya aap aaj ki sale, cash collection, udhaar baaki, product stock, ya kharche ke baare mein pooch rahe hain?',
        te: 'Meeru ee roju sale, cash collection, appu baaki, stock leda kharchu gurinchi adugutunnara?',
      });

  return {
    id,
    intent: 'CLARIFICATION_NEEDED',
    question: q,
    normalizedQuery: norm.canonicalText,
    headline: clarificationMsg,
    spokenText: clarificationMsg,
    details: [
      `Original query: "${q}"`,
      `Confirmed shop data available: ${state.sales.length} bills · ${state.products.length} products · ${state.customers.length} customers`,
    ],
    matchedTopic: 'Clarification Needed',
    understood: false,
    language,
    timestamp,
  };
}
