import {
  adjustProductStock,
  commitConfirmedExpense,
  commitConfirmedPurchase,
  commitConfirmedRepayment,
  commitConfirmedSale,
  upsertProduct,
} from '../storage/shopStore';
import {
  ParsedTransactionDraft,
  PaymentMethod,
  SaleLineItem,
  ShopState,
  VoiceLanguage,
} from '../types';
import {
  formatDateShort,
  isSameLocalDay,
  isSameLocalMonth,
  isWithinLastDays,
  roundMoney,
} from './format';
import { answerShopQuestion } from './shopQuery';
import { detectUtteranceLanguage, handleMemoryCommand } from './voiceMemory';
import { parseVoiceTransaction } from './voiceParser';

export type ConversationMachineState =
  | 'IDLE'
  | 'LISTENING'
  | 'PROCESSING'
  | 'AWAITING_CONFIRMATION'
  | 'SAVING'
  | 'SPEAKING'
  | 'ERROR';

export interface ConversationContext {
  pendingDraft: ParsedTransactionDraft | null;
  confirmedPromptedDraftIds: string[];
  savedDraftIds: string[];
  lastCustomerName: string | null;
  lastProductId: string | null;
}

export interface ConversationTurnResult {
  replyText: string;
  spokenText: string;
  nextContext: ConversationContext;
  nextState?: ShopState;
  savedBillId?: string;
  awaitingConfirmation: boolean;
  awaitingClarification: boolean;
  shouldStopSession?: boolean;
  statusTag: string;
  responseLanguage?: VoiceLanguage;
  error?: string;
}
export function createInitialConversationContext(): ConversationContext {
  return {
    pendingDraft: null,
    confirmedPromptedDraftIds: [],
    savedDraftIds: [],
    lastCustomerName: null,
    lastProductId: null,
  };
}

/**
 * Recognizes affirmative confirmation responses in English, Hindi, Telugu, and mixed speech.
 * Rejects unrelated sentences so random speech is never treated as confirmation.
 */
export function isAffirmativeConfirmation(text: string): boolean {
  const clean = text
    .trim()
    .toLowerCase()
    .replace(/[.,!?।]+$/g, '')
    .replace(/\s+/g, ' ');

  if (!clean) return false;

  const exactMatches = new Set([
    'yes',
    'yes please',
    'yes confirm',
    'yes save',
    'yes save it',
    'yeah',
    'yep',
    'yup',
    'ok',
    'okay',
    'ok save',
    'okay save',
    'ok confirm',
    'confirm',
    'confirm it',
    'confirmed',
    'save',
    'save it',
    'done',
    'correct',
    'right',
    'sure',
    'proceed',
    'go ahead',
    'do it',
    // Hindi / Hinglish
    'haan',
    'ha',
    'han',
    'haan ji',
    'han ji',
    'haanji',
    'ji',
    'ji haan',
    'karo',
    'kar do',
    'kardo',
    'save karo',
    'save kar do',
    'confirm karo',
    'confirm kar do',
    'theek hai',
    'thik hai',
    'theek',
    'thik',
    'bilkul',
    'sahi hai',
    'sahi',
    'हाँ',
    'हां',
    'जी',
    'जी हाँ',
    'करो',
    'कर दो',
    'सेव करो',
    'ठीक है',
    'सही है',
    // Telugu / Tenglish
    'avunu',
    'avunu cheyyi',
    'avunu save cheyyi',
    'sare',
    'sare cheyyi',
    'cheyyi',
    'chey',
    'save cheyyi',
    'confirm cheyyi',
    'ok cheyyi',
    'అవును',
    'సరే',
    'చేయి',
    'సేవ్ చేయి',
        // Tamil
    'ஆம்',
    'ஆமாம்',
    'சரி',
    'செய்',
    'செய்யுங்கள்',
    'சேமி',
    'உறுதி',

    // Kannada
    'ಹೌದು',
    'ಸರಿ',
    'ಮಾಡಿ',
    'ಮಾಡು',
    'ಉಳಿಸಿ',
    'ಖಚಿತಪಡಿಸಿ',

    // Malayalam
    'അതെ',
    'ശരി',
    'ചെയ്യൂ',
    'ചെയ്യുക',
    'സേവ് ചെയ്യൂ',
    'ഉറപ്പാണ്',

    // Marathi
    'हो',
    'होय',
    'ठीक',
    'ठीक आहे',
    'करा',
    'जतन करा',

    // Bengali
    'হ্যাঁ',
    'হ্যা',
    'ঠিক আছে',
    'করুন',
    'সংরক্ষণ করুন',
  ]);

  if (exactMatches.has(clean)) return true;

  // Handle short repeated confirmations like "haan haan", "yes yes", "ok ok"
  const words = clean.split(' ');
  if (words.length <= 3 && words.every((w) => exactMatches.has(w))) {
    return true;
  }
  // Short explicit confirm phrases up to 4 words
  if (
    words.length <= 4 &&
    /^(yes|yeah|haan|ha|han|ji|ok|okay|avunu|sare)\s+(save|confirm|karo|kar do|cheyyi|it|please|bhai|garu)(\s+(it|karo|cheyyi|please))?$/i.test(
      clean
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Recognizes negative / cancellation responses in English, Hindi, Telugu, and mixed speech.
 */
export function isNegativeCancellation(text: string): boolean {
  const clean = text
    .trim()
    .toLowerCase()
    .replace(/[.,!?।]+$/g, '')
    .replace(/\s+/g, ' ');

  if (!clean) return false;

  const exactNegatives = new Set([
    'no',
    'nope',
    'cancel',
    'cancel it',
    'stop',
    'stop it',
    'discard',
    "don't",
    'dont',
    "don't save",
    'dont save',
    'do not save',
    'abort',
    'nevermind',
    'never mind',
    'forget it',
    // Hindi / Hinglish
    'nahi',
    'nahin',
    'na',
    'mat karo',
    'mat save karo',
    'save mat karo',
    'ruko',
    'cancel karo',
    'band karo',
    'rehne do',
    'नहीं',
    'मत करो',
    'रुको',
    'कैंसल करो',
    // Telugu / Tenglish
    'kaadu',
    'kadu',
    'vaddu',
    'oddu',
    'apeyyi',
    'cancel cheyyi',
    'save vaddu',
    'వద్దు',
    'కాదు',
    'ఆపేయి',
        // Tamil
    'இல்லை',
    'வேண்டாம்',
    'நிறுத்து',
    'ரத்து செய்',
    'சேமிக்க வேண்டாம்',

    // Kannada
    'ಬೇಡ',
    'ಇಲ್ಲ',
    'ನಿಲ್ಲಿಸಿ',
    'ರದ್ದು ಮಾಡಿ',
    'ಉಳಿಸಬೇಡಿ',

    // Malayalam
    'വേണ്ട',
    'ഇല്ല',
    'നിർത്തുക',
    'റദ്ദാക്കുക',
    'സേവ് ചെയ്യേണ്ട',

    // Marathi
    'नको',
    'नाही',
    'थांबा',
    'रद्द करा',
    'सेव्ह करू नका',

    // Bengali
    'না',
    'নেই',
    'থামুন',
    'বাতিল করুন',
    'সংরক্ষণ করবেন না',
  ]);

  if (exactNegatives.has(clean)) return true;

  const words = clean.split(' ');
  if (words.length <= 3 && words.every((w) => exactNegatives.has(w))) {
    return true;
  }

  return false;
}

function pickLang<T>(
  lang: VoiceLanguage,
  map: Partial<Record<VoiceLanguage, T>> & { en: T }
): T {
  return map[lang] ?? map.en;
}

function formatRupeePlain(amount: number): string {
  const n = Math.round(amount * 100) / 100;
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

export function detectQueryReply(
  input: string,
  lang: VoiceLanguage,
  state: ShopState,
  context: ConversationContext
): {
  matched: boolean;
  replyText: string;
  spokenText: string;
  nextContext: ConversationContext;
  statusTag: string;
} | null {
  let lower = input.toLowerCase().trim();

  if (
    context.lastCustomerName &&
    /\b(his|her|him|unka|uski|uske|athani|ame|valla)\b/i.test(lower)
  ) {
    lower = `${lower} ${context.lastCustomerName.toLowerCase()}`;
  }

  const hasTransactionAction =
    /\b(paid|pay|gave|bought|buy|sold|sell|add|record|repay|diye|diya|ichadu|ichindi|becho|kharida|konnadu|ammu|udhaar add|appu rayi|likho|spend|spent)\b/i.test(
      lower
    );
  const hasTransactionNumber =
    /\d/.test(lower.replace(/\b7\s*days\b/gi, '')) ||
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|ek|do|teen|char|chaar|paanch|oka|okati|rendu|moodu|naalugu|aidu|kilo|kg|bag|bags|packet|packets|litre|liter)\b/i.test(
      lower
    );
  if (!hasTransactionAction && !hasTransactionNumber) {
    const unified = answerShopQuestion(input, state, lang, context.lastCustomerName);
    if (unified.understood) {
      return {
        matched: true,
        replyText: unified.headline,
        spokenText: unified.spokenText,
        nextContext: {
          ...context,
          lastCustomerName: unified.rememberedCustomer || context.lastCustomerName,
        },
        statusTag: unified.matchedTopic,
      };
    }
  }

  // 1. Customer transaction history
  if (/\b(history|transactions|ledger|khata|hisaab|record|charitra)\b/i.test(lower)) {
    const cust = state.customers.find((c) => lower.includes(c.name.toLowerCase()));
    if (cust) {
      const custSales = state.sales.filter((s) => s.customerId === cust.id);
      const custRepays = state.repayments.filter((r) => r.customerId === cust.id);
      const recentSale = custSales[0];
      const recentRepay = custRepays[0];

      const summaryEn = `${cust.name} has ${custSales.length} sale(s) and ${custRepays.length} repayment(s). Current balance is ₹${formatRupeePlain(cust.outstandingUdhaar)}.${
        recentSale
          ? ` Last bill: ${recentSale.invoiceNumber} for ₹${formatRupeePlain(recentSale.totalAmount)} on ${formatDateShort(recentSale.date)}.`
          : ''
      }${recentRepay ? ` Last repayment: ₹${formatRupeePlain(recentRepay.amount)}.` : ''}`;

      const summaryHi = `${cust.name} ke ${custSales.length} bills aur ${custRepays.length} payments recorded hain. Abhi ${formatRupeePlain(cust.outstandingUdhaar)} rupaye udhaar baaki hai.${
        recentSale ? ` Aakhri bill ${formatRupeePlain(recentSale.totalAmount)} rupaye ka tha.` : ''
      }`;

      const summaryTe = `${cust.name} ki ${custSales.length} bills mariyu ${custRepays.length} payments unnayi. Prastutam ${formatRupeePlain(cust.outstandingUdhaar)} rupayalu baaki undi.`;

      const text = pickLang(lang, { en: summaryEn, hi: summaryHi, te: summaryTe });
      return {
        matched: true,
        replyText: text,
        spokenText: text,
        nextContext: { ...context, lastCustomerName: cust.name },
        statusTag: 'Customer History',
      };
    }
  }

  // 2. Who owes the most?
  if (
    /who owes|highest udhaar|most udhaar|sabse zyada udhaar|sabse jyada|evari daggara|ekkuva appu|most credit/.test(
      lower
    )
  ) {
    const debtors = [...state.customers]
      .filter((c) => c.outstandingUdhaar > 0)
      .sort((a, b) => b.outstandingUdhaar - a.outstandingUdhaar);

    if (debtors.length === 0) {
      const msg = pickLang(lang, {
        en: 'No customer owes any udhaar right now. All balances are zero.',
        hi: 'Abhi kisi bhi customer par koi udhaar baaki nahi hai.',
        te: 'Prastutam evari daggara appu baaki ledu.',
      });
      return {
        matched: true,
        replyText: msg,
        spokenText: msg,
        nextContext: context,
        statusTag: 'Top Debtor',
      };
    }

    const top = debtors[0];
    const msg = pickLang(lang, {
      en: `${top.name} owes you the most at ₹${formatRupeePlain(top.outstandingUdhaar)}.`,
      hi: `Sabse zyada udhaar ${top.name} par hai, ${formatRupeePlain(top.outstandingUdhaar)} rupaye.`,
      te: `Andarikante ekkuva appu ${top.name} daggara ${formatRupeePlain(top.outstandingUdhaar)} rupayalu undi.`,
    });
    return {
      matched: true,
      replyText: msg,
      spokenText: msg,
      nextContext: { ...context, lastCustomerName: top.name },
      statusTag: 'Top Debtor',
    };
  }

  // 3. Specific customer balance query
  const hasActionVerb =
    /\b(paid|pay|gave|bought|buy|sold|sell|add|record|repay|diye|diya|ichadu|ichindi|becho|kharida|konnadu|ammu|udhaar add|appu rayi)\b/i.test(
      lower
    );
  const isBalanceQuestion =
    /\b(how much|kitna|kitni|entha|balance|owe|owes|baaki|baki|due|udhaar|udhar|appu|check|batao|cheppu|tell)\b/i.test(
      lower
    );

  if (!hasActionVerb && isBalanceQuestion) {
    for (const cust of state.customers) {
      if (lower.includes(cust.name.toLowerCase())) {
        const msg = pickLang(lang, {
          en: `${cust.name} has an outstanding udhaar balance of ₹${formatRupeePlain(cust.outstandingUdhaar)}.`,
          hi: `${cust.name} par ${formatRupeePlain(cust.outstandingUdhaar)} rupaye udhaar baaki hai.`,
          te: `${cust.name} daggara ${formatRupeePlain(cust.outstandingUdhaar)} rupayalu appu baaki undi.`,
        });
        return {
          matched: true,
          replyText: msg,
          spokenText: msg,
          nextContext: { ...context, lastCustomerName: cust.name },
          statusTag: 'Customer Balance',
        };
      }
    }
  }

  // 4. Total outstanding udhaar query
  if (
    !hasActionVerb &&
    /\b(udhaar|udhar|credit|baaki|baki|appu|उधार|బాకీ)\b/i.test(lower) &&
    isBalanceQuestion
  ) {
    const totalOutstanding = roundMoney(
      state.customers.reduce((s, c) => s + c.outstandingUdhaar, 0)
    );
    const activeCount = state.customers.filter((c) => c.outstandingUdhaar > 0).length;
    const msg = pickLang(lang, {
      en: `Total outstanding udhaar is ₹${formatRupeePlain(totalOutstanding)} across ${activeCount} customer${activeCount === 1 ? '' : 's'}.`,
      hi: `Kul ${activeCount} customers par ${formatRupeePlain(totalOutstanding)} rupaye udhaar baaki hai.`,
      te: `Motham ${activeCount} mandi customers daggara ${formatRupeePlain(totalOutstanding)} rupayalu baaki undi.`,
    });
    return {
      matched: true,
      replyText: msg,
      spokenText: msg,
      nextContext: context,
      statusTag: 'Total Udhaar',
    };
  }
  // 5. Low-stock products query
  if (
    /low stock|low in stock|out of stock|kam stock|takkuva stock|shortage|reorder|कम स्टॉक|తక్కువ స్టాక్/.test(
      lower
    )
  ) {
    const low = state.products.filter((p) => p.stock <= p.lowStockThreshold);
    if (low.length === 0) {
      const msg = pickLang(lang, {
        en: 'All products are well stocked right now. No low-stock alerts.',
        hi: 'Abhi sabhi products ka stock sahi hai. Koi item kam nahi hai.',
        te: 'Prastutam anni products stock lo unnayi. Takkuva stock emi ledu.',
      });
      return {
        matched: true,
        replyText: msg,
        spokenText: msg,
        nextContext: context,
        statusTag: 'Stock Check',
      };
    }
    const listStr = low.map((p) => `${p.name} (${p.stock} ${p.unit})`).join(', ');
    const msg = pickLang(lang, {
      en: `${low.length} product${low.length === 1 ? ' is' : 's are'} low in stock: ${listStr}.`,
      hi: `${low.length} items kam stock mein hain: ${listStr}.`,
      te: `${low.length} items stock takkuvaga unnayi: ${listStr}.`,
    });
    return {
      matched: true,
      replyText: msg,
      spokenText: msg,
      nextContext: context,
      statusTag: 'Low Stock Alert',
    };
  }

  // 6. Specific product stock query
  if (
    !hasActionVerb &&
    /\b(stock|left|available|bacha|bache|baki|kitna|kitni|entha|undi|unnayi|remaining|how much)\b/i.test(
      lower
    )
  ) {
    for (const prod of state.products) {
      const terms = [prod.name.toLowerCase(), ...prod.aliases.map((a) => a.toLowerCase())];
      if (terms.some((t) => lower.includes(t))) {
        const msg = pickLang(lang, {
          en: `You have ${prod.stock} ${prod.unit}${prod.stock === 1 ? '' : 's'} of ${prod.name} left in stock.`,
          hi: `Aapke stock mein ${prod.stock} ${prod.name.toLowerCase()}s bache hain.`,
          te: `Mee stock lo ${prod.stock} ${prod.unit} ${prod.name} migili undi.`,
        });
        return {
          matched: true,
          replyText: msg,
          spokenText: msg,
          nextContext: { ...context, lastProductId: prod.id },
          statusTag: 'Product Stock',
        };
      }
    }
  }

  // 7. Cash collected today query
  if (
    !hasActionVerb &&
    /\b(cash|collect|collected|aaya|mila|vachindi|rokham|నగదు|नकद)\b/i.test(lower) &&
    /\b(how much|kitna|entha|today|aaj|ee roju|total|report)\b/i.test(lower)
  ) {
    const todaySalesCash = roundMoney(
      state.sales
        .filter((s) => s.confirmed && isSameLocalDay(s.date))
        .reduce((a, b) => a + b.cashPaid, 0)
    );
    const todayRepaid = roundMoney(
      state.repayments
        .filter((r) => r.confirmed && isSameLocalDay(r.date))
        .reduce((a, b) => a + b.amount, 0)
    );
    const totalCash = roundMoney(todaySalesCash + todayRepaid);
    const msg = pickLang(lang, {
      en: `You collected ₹${formatRupeePlain(totalCash)} today (₹${formatRupeePlain(todaySalesCash)} from sales and ₹${formatRupeePlain(todayRepaid)} from udhaar repayments).`,
      hi: `Aaj kul ${formatRupeePlain(totalCash)} rupaye cash collect hua hai (${formatRupeePlain(todaySalesCash)} sales se aur ${formatRupeePlain(todayRepaid)} udhaar wapas se).`,
      te: `Ee roju motham ${formatRupeePlain(totalCash)} rupayalu cash vachindi (sales nundi ${formatRupeePlain(todaySalesCash)} mariyu appu vasulu ${formatRupeePlain(todayRepaid)}).`,
    });
    return {
      matched: true,
      replyText: msg,
      spokenText: msg,
      nextContext: context,
      statusTag: 'Cash Collected',
    };
  }

  // 8. Expenses query
  if (
    !hasActionVerb &&
    /\b(expense|expenses|kharcha|kharch|kharchu|खर्च|ఖర్చు)\b/i.test(lower) &&
    /\b(how much|what|kitna|entha|today|aaj|ee roju|month|total)\b/i.test(lower)
  ) {
    const isMonth = /month|mahine|nela/.test(lower);
    const matchedExps = state.expenses.filter((e) =>
      isMonth ? isSameLocalMonth(e.date) : isSameLocalDay(e.date)
    );
    const totalExp = roundMoney(matchedExps.reduce((s, e) => s + e.amount, 0));
    const msg = pickLang(lang, {
      en: `${isMonth ? "This month's" : "Today's"} confirmed expenses total ₹${formatRupeePlain(totalExp)} across ${matchedExps.length} entry${matchedExps.length === 1 ? '' : 's'}.`,
      hi: `${isMonth ? 'Is mahine ka' : 'Aaj ka'} kul kharcha ${formatRupeePlain(totalExp)} rupaye hai.`,
      te: `${isMonth ? 'Ee nela' : 'Ee roju'} motham kharchu ${formatRupeePlain(totalExp)} rupayalu.`,
    });
    return {
      matched: true,
      replyText: msg,
      spokenText: msg,
      nextContext: context,
      statusTag: 'Expenses Report',
    };
  }

  // 9. Reports / Profit / Sales summary query
  if (
    !hasActionVerb &&
    /\b(sale|sales|bikri|sell|sold|report|profit|kamai|munafa|ammakalu|बिक्री|అమ్మకాలు)\b/i.test(
      lower
    ) &&
    /\b(how much|what|show|tell|kitna|kitni|entha|today|aaj|ee roju|week|month|daily|report|hua|huyi|ayindi)\b/i.test(
      lower
    )
  ) {
    if (/\b(profit|kamai|munafa|laabham)\b/i.test(lower)) {
      const monthSales = state.sales.filter((s) => isSameLocalMonth(s.date));
      const rev = roundMoney(monthSales.reduce((a, b) => a + b.totalAmount, 0));
      const cogs = roundMoney(
        monthSales.reduce(
          (a, s) => a + s.items.reduce((x, it) => x + it.quantity * it.purchaseCostPerUnit, 0),
          0
        )
      );
      const exps = roundMoney(
        state.expenses.filter((e) => isSameLocalMonth(e.date)).reduce((a, b) => a + b.amount, 0)
      );
      const profit = roundMoney(rev - cogs - exps);
      const msg = pickLang(lang, {
        en: `This month's estimated net profit is ₹${formatRupeePlain(profit)} on ₹${formatRupeePlain(rev)} sales.`,
        hi: `Is mahine ka estimated profit ${formatRupeePlain(profit)} rupaye hai (${formatRupeePlain(rev)} rupaye sales par).`,
        te: `Ee nela andaju laabham ${formatRupeePlain(profit)} rupayalu (${formatRupeePlain(rev)} sales meeda).`,
      });
      return {
        matched: true,
        replyText: msg,
        spokenText: msg,
        nextContext: context,
        statusTag: 'Profit Report',
      };
    }

    if (/\b(week|weekly|7 days|hafte)\b/i.test(lower)) {
      const weekSales = state.sales.filter((s) => isWithinLastDays(s.date, 7));
      const total = roundMoney(weekSales.reduce((a, b) => a + b.totalAmount, 0));
      const msg = pickLang(lang, {
        en: `Sales in the last 7 days total ₹${formatRupeePlain(total)} across ${weekSales.length} bills.`,
        hi: `Pichle 7 din mein kul sales ${formatRupeePlain(total)} rupaye hain.`,
        te: `Gata 7 rojullo motham sales ${formatRupeePlain(total)} rupayalu.`,
      });
      return {
        matched: true,
        replyText: msg,
        spokenText: msg,
        nextContext: context,
        statusTag: 'Weekly Sales',
      };
    }

    if (/\b(month|monthly|mahine|nela)\b/i.test(lower)) {
      const monthSales = state.sales.filter((s) => isSameLocalMonth(s.date));
      const total = roundMoney(monthSales.reduce((a, b) => a + b.totalAmount, 0));
      const msg = pickLang(lang, {
        en: `This month's total sales are ₹${formatRupeePlain(total)} across ${monthSales.length} bills.`,
        hi: `Is mahine mein kul sales ${formatRupeePlain(total)} rupaye hain.`,
        te: `Ee nela motham sales ${formatRupeePlain(total)} rupayalu.`,
      });
      return {
        matched: true,
        replyText: msg,
        spokenText: msg,
        nextContext: context,
        statusTag: 'Monthly Sales',
      };
    }

    const todaySales = state.sales.filter((s) => isSameLocalDay(s.date));
    const total = roundMoney(todaySales.reduce((a, b) => a + b.totalAmount, 0));
    const cash = roundMoney(todaySales.reduce((a, b) => a + b.cashPaid, 0));
    const udhaar = roundMoney(todaySales.reduce((a, b) => a + b.udhaarAmount, 0));
    const isFullReport = /\breport\b/i.test(lower);

    const msg = pickLang(lang, {
      en: isFullReport
        ? `Today's report: Total sales ₹${formatRupeePlain(total)} from ${todaySales.length} bills, cash ₹${formatRupeePlain(cash)}, udhaar ₹${formatRupeePlain(udhaar)}.`
        : `Today's total sales in your shop are ₹${formatRupeePlain(total)} across ${todaySales.length} bill${todaySales.length === 1 ? '' : 's'}.`,
      hi: isFullReport
        ? `Aaj ki report: Kul sales ${formatRupeePlain(total)} rupaye, cash ${formatRupeePlain(cash)} rupaye, aur udhaar ${formatRupeePlain(udhaar)} rupaye hai.`
        : `Aaj aapki demo shop mein total sales ${formatRupeePlain(total)} rupaye hain.`,
      te: isFullReport
        ? `Ee roju report: Motham sales ${formatRupeePlain(total)} rupayalu, cash ${formatRupeePlain(cash)}, appu ${formatRupeePlain(udhaar)} rupayalu.`
        : `Ee roju mee shop lo motham sales ${formatRupeePlain(total)} rupayalu.`,
    });
    return {
      matched: true,
      replyText: msg,
      spokenText: msg,
      nextContext: context,
      statusTag: "Today's Sales",
    };
  }

  return null;
}
function buildConfirmationPrompt(draft: ParsedTransactionDraft, lang: VoiceLanguage): string {
  if (draft.intent === 'sale') {
    const itemDesc = draft.items
      .map((i) => `${i.quantity} ${i.unit} ${i.productName}`)
      .join(' and ');
    const total = formatRupeePlain(draft.totalAmount || 0);
    const cash = formatRupeePlain(draft.cashPaid ?? (draft.totalAmount || 0));
    const udhaar = formatRupeePlain(draft.udhaarAmount || 0);

    if ((draft.udhaarAmount || 0) > 0) {
      return pickLang(lang, {
        en: `Sale for ${draft.customerName}: ${itemDesc}, total ₹${total} with ₹${cash} cash and ₹${udhaar} udhaar. Should I save this sale?`,
        hi: `${draft.customerName} ko ${itemDesc} becha, total ${total} rupaye hai, ${cash} rupaye cash aur ${udhaar} rupaye udhaar. Kya main sale save karun?`,
        te: `${draft.customerName} ki ${itemDesc}, motham ${total} rupayalu, ${cash} cash mariyu ${udhaar} appu. Nenu sale save cheyyana?`,
        'ta-IN': `${draft.customerName}க்கு ${itemDesc} விற்றேன். மொத்தம் ₹${total}, ரொக்கம் ₹${cash}, கடன் ₹${udhaar}. இந்த விற்பனையை சேமிக்கலாமா?`,
        'kn-IN': `${draft.customerName} ಅವರಿಗೆ ${itemDesc} ಮಾರಾಟ ಮಾಡಲಾಗಿದೆ. ಒಟ್ಟು ₹${total}, ನಗದು ₹${cash}, ಬಾಕಿ ₹${udhaar}. ಈ ಮಾರಾಟವನ್ನು ಉಳಿಸಬೇಕೇ?`,
        'ml-IN': `${draft.customerName} ന് ${itemDesc} വിറ്റു. ആകെ ₹${total}, പണം ₹${cash}, കടം ₹${udhaar}. ഈ വിൽപ്പന രേഖപ്പെടുത്തട്ടേ?`,
        'mr-IN': `${draft.customerName} यांना ${itemDesc} विकले. एकूण ₹${total}, रोख ₹${cash}, उधार ₹${udhaar}. ही विक्री सेव्ह करू का?`,
        'bn-IN': `${draft.customerName} এর কাছে ${itemDesc} বিক্রি হয়েছে। মোট ₹${total}, নগদ ₹${cash}, বাকি ₹${udhaar}। এই বিক্রিটি সংরক্ষণ করব?`,
      });
    }

    return pickLang(lang, {
      en: `Total for ${itemDesc} is ₹${total}. Should I save this sale?`,
      hi: `${itemDesc} ka total ${total} rupaye hai. Kya main sale save karun?`,
      te: `${itemDesc} motham ${total} rupayalu ayindi. Sale save cheyyana?`,
      'ta-IN': `${itemDesc} மொத்தம் ₹${total}. இந்த விற்பனையை சேமிக்கலாமா?`,
      'kn-IN': `${itemDesc} ಒಟ್ಟು ₹${total}. ಈ ಮಾರಾಟವನ್ನು ಉಳಿಸಬೇಕೇ?`,
      'ml-IN': `${itemDesc} ആകെ ₹${total}. ഈ വിൽപ്പന രേഖപ്പെടുത്തട്ടേ?`,
      'mr-IN': `${itemDesc} ची एकूण किंमत ₹${total}. ही विक्री सेव्ह करू का?`,
      'bn-IN': `${itemDesc} এর মোট ₹${total}। এই বিক্রিটি সংরক্ষণ করব?`,
    });
  }

  if (draft.intent === 'repayment') {
    const amt = formatRupeePlain(draft.totalAmount || 0);
    return pickLang(lang, {
      en: `Record ₹${amt} udhaar repayment from ${draft.customerName}. Should I confirm?`,
      hi: `${draft.customerName} ka ${amt} rupaye repayment record karne hain. Confirm karein?`,
      te: `${draft.customerName} daggara nundi ${amt} rupayalu appu vasulu record cheyyala? Confirm cheyyandi.`,
      'ta-IN': `${draft.customerName} இடமிருந்து ₹${amt} கடன் திரும்பப் பெற்றதை பதிவு செய்யலாமா?`,
      'kn-IN': `${draft.customerName} ಅವರಿಂದ ₹${amt} ಸಾಲ ಮರುಪಾವತಿಯನ್ನು ದಾಖಲಿಸಬೇಕೇ?`,
      'ml-IN': `${draft.customerName} ൽ നിന്ന് ₹${amt} കടം തിരിച്ചടച്ചത് രേഖപ്പെടുത്തട്ടേ?`,
      'mr-IN': `${draft.customerName} यांच्याकडून ₹${amt} उधारीची परतफेड नोंदवू का?`,
      'bn-IN': `${draft.customerName} এর কাছ থেকে ₹${amt} ধার পরিশোধ নথিভুক্ত করব?`,
    });
  }

  if (draft.intent === 'udhaar_add') {
    const amt = formatRupeePlain(draft.totalAmount || 0);
    return pickLang(lang, {
      en: `Add ₹${amt} udhaar to ${draft.customerName}'s account. Confirm?`,
      hi: `${draft.customerName} ke account mein ${amt} rupaye udhaar add karne hain. Confirm karein?`,
      te: `${draft.customerName} khata lo ${amt} rupayalu appu add cheyyala? Confirm cheyyandi.`,
      'ta-IN': `${draft.customerName} கணக்கில் ₹${amt} கடனை சேர்க்கலாமா? உறுதிப்படுத்துங்கள்.`,
      'kn-IN': `${draft.customerName} ಅವರ ಖಾತೆಗೆ ₹${amt} ಸಾಲವನ್ನು ಸೇರಿಸಬೇಕೇ?`,
      'ml-IN': `${draft.customerName} ന്റെ അക്കൗണ്ടിൽ ₹${amt} കടം ചേർക്കട്ടേ?`,
      'mr-IN': `${draft.customerName} यांच्या खात्यात ₹${amt} उधारी जोडू का?`,
      'bn-IN': `${draft.customerName} এর খাতায় ₹${amt} ধার যোগ করব?`,
    });
  }

  if (draft.intent === 'purchase') {
    const item = draft.items[0];
    const amt = formatRupeePlain(draft.totalAmount || 0);
    return pickLang(lang, {
      en: `Record stock purchase of ${item?.quantity} ${item?.unit} ${item?.productName} from ${draft.supplierName} for ₹${amt}. Should I save?`,
      hi: `${draft.supplierName} se ${item?.quantity} ${item?.productName} ${amt} rupaye mein kharida hai. Stock mein add karun?`,
      te: `${draft.supplierName} nundi ${item?.quantity} ${item?.productName} ${amt} rupayalaku konnaru. Stock lo add cheyyana?`,
      'ta-IN': `${draft.supplierName} இடமிருந்து ${item?.quantity} ${item?.unit} ${item?.productName} ₹${amt}க்கு வாங்கியதை இருப்பில் சேர்க்கலாமா?`,
      'kn-IN': `${draft.supplierName} ಅವರಿಂದ ${item?.quantity} ${item?.unit} ${item?.productName} ₹${amt} ಗೆ ಖರೀದಿಸಿದುದನ್ನು ಸ್ಟಾಕ್‌ಗೆ ಸೇರಿಸಬೇಕೇ?`,
      'ml-IN': `${draft.supplierName} ൽ നിന്ന് ${item?.quantity} ${item?.unit} ${item?.productName} ₹${amt} ന് വാങ്ങിയത് സ്റ്റോക്കിൽ ചേർക്കട്ടേ?`,
      'mr-IN': `${draft.supplierName} कडून ${item?.quantity} ${item?.unit} ${item?.productName} ₹${amt} ला खरेदी केले. स्टॉकमध्ये जोडू का?`,
      'bn-IN': `${draft.supplierName} এর কাছ থেকে ${item?.quantity} ${item?.unit} ${item?.productName} ₹${amt} দিয়ে কেনা হয়েছে। স্টকে যোগ করব?`,
    });
  }

  if (draft.intent === 'expense') {
    const amt = formatRupeePlain(draft.totalAmount || 0);
    return pickLang(lang, {
      en: `Record ₹${amt} expense under ${draft.expenseCategory}. Should I save?`,
      hi: `${draft.expenseCategory} ke liye ${amt} rupaye kharcha save karna hai. Confirm karein?`,
      te: `${draft.expenseCategory} kosam ${amt} rupayalu kharchu save cheyyana?`,
      'ta-IN': `${draft.expenseCategory} செலவாக ₹${amt} பதிவு செய்து சேமிக்கலாமா?`,
      'kn-IN': `${draft.expenseCategory} ಅಡಿಯಲ್ಲಿ ₹${amt} ಖರ್ಚನ್ನು ದಾಖಲಿಸಿ ಉಳಿಸಬೇಕೇ?`,
      'ml-IN': `${draft.expenseCategory} വിഭാഗത്തിൽ ₹${amt} ചെലവ് രേഖപ്പെടുത്തട്ടേ?`,
      'mr-IN': `${draft.expenseCategory} अंतर्गत ₹${amt} खर्च नोंदवून सेव्ह करू का?`,
      'bn-IN': `${draft.expenseCategory} খাতে ₹${amt} খরচ সংরক্ষণ করব?`,
    });
  }

  if (draft.intent === 'stock_adjust') {
    const item = draft.items[0];
    const isDeduct = draft.stockDeltaDirection === 'deduct';
    return pickLang(lang, {
      en: `${isDeduct ? 'Deduct' : 'Add'} ${item?.quantity} ${item?.unit} ${item?.productName} ${isDeduct ? 'from' : 'to'} inventory. Confirm?`,
      hi: `Stock mein ${item?.quantity} ${item?.productName} ${isDeduct ? 'kam karne' : 'add karne'} hain. Confirm karein?`,
      te: `Stock lo ${item?.quantity} ${item?.productName} ${isDeduct ? 'tagginchala' : 'kalapala'}? Confirm cheyyandi.`,
      'ta-IN': `${item?.quantity} ${item?.unit} ${item?.productName} ${isDeduct ? 'இருப்பிலிருந்து குறைக்க' : 'இருப்பில் சேர்க்க'}. உறுதிப்படுத்துங்கள்.`,
      'kn-IN': `${item?.quantity} ${item?.unit} ${item?.productName} ${isDeduct ? 'ಸ್ಟಾಕ್‌ನಿಂದ ಕಡಿಮೆ' : 'ಸ್ಟಾಕ್‌ಗೆ ಸೇರಿಸ'}ಬೇಕೇ?`,
      'ml-IN': `${item?.quantity} ${item?.unit} ${item?.productName} ${isDeduct ? 'സ്റ്റോക്കിൽ നിന്ന് കുറയ്ക്ക' : 'സ്റ്റോക്കിൽ ചേർക്ക'}ട്ടേ?`,
      'mr-IN': `${item?.quantity} ${item?.unit} ${item?.productName} ${isDeduct ? 'स्टॉकमधून कमी' : 'स्टॉकमध्ये जोड'}ू का?`,
      'bn-IN': `${item?.quantity} ${item?.unit} ${item?.productName} ${isDeduct ? 'স্টক থেকে কমাব' : 'স্টকে যোগ করব'}?`,
    });
  }

  if (draft.intent === 'product_add') {
    const price = formatRupeePlain(draft.totalAmount || 0);
    return pickLang(lang, {
      en: `Add new product ${draft.newProductName} at ₹${price} per ${draft.newProductUnit || 'kg'}. Confirm?`,
      hi: `Naya product ${draft.newProductName} ${price} rupaye per ${draft.newProductUnit || 'kg'} add karna hai. Confirm karein?`,
      te: `Kotta product ${draft.newProductName} ${price} rupayalu per ${draft.newProductUnit || 'kg'} add cheyyala?`,
      'ta-IN': `${draft.newProductName} என்ற புதிய பொருளை ${draft.newProductUnit || 'kg'}க்கு ₹${price} விலையில் சேர்க்கலாமா?`,
      'kn-IN': `${draft.newProductName} ಎಂಬ ಹೊಸ ಉತ್ಪನ್ನವನ್ನು ${draft.newProductUnit || 'kg'} ಗೆ ₹${price} ಬೆಲೆಯಲ್ಲಿ ಸೇರಿಸಬೇಕೇ?`,
      'ml-IN': `${draft.newProductName} എന്ന പുതിയ ഉൽപ്പന്നം ${draft.newProductUnit || 'kg'} ന് ₹${price} വിലയിൽ ചേർക്കട്ടേ?`,
      'mr-IN': `${draft.newProductName} हा नवीन उत्पादन ${draft.newProductUnit || 'kg'} ला ₹${price} दराने जोडू का?`,
      'bn-IN': `${draft.newProductName} নতুন পণ্যটি ${draft.newProductUnit || 'kg'} প্রতি ₹${price} দামে যোগ করব?`,
    });
  }

  return pickLang(lang, {
    en: 'Please review the details and confirm to save.',
    hi: 'Details check karke confirm karein.',
    te: 'Vivaralu chusi confirm cheyyandi.',
    'ta-IN': 'விவரங்களைச் சரிபார்த்து சேமிக்க உறுதிப்படுத்துங்கள்.',
    'kn-IN': 'ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ ಉಳಿಸಲು ದೃಢೀಕರಿಸಿ.',
    'ml-IN': 'വിവരങ്ങൾ പരിശോധിച്ച് സേവ് ചെയ്യാൻ സ്ഥിരീകരിക്കുക.',
    'mr-IN': 'तपशील तपासून सेव्ह करण्यासाठी पुष्टी करा.',
    'bn-IN': 'বিস্তারিত যাচাই করে সংরক্ষণ নিশ্চিত করুন।',
  });
}  

function buildClarificationPrompt(draft: ParsedTransactionDraft, lang: VoiceLanguage): string {
  const first = draft.clarifications[0];
  if (!first) return '';

  if (first.field === 'customer') {
    return pickLang(lang, {
      en: 'Which customer account should I add this to? Please say the customer name.',
      hi: 'Kis customer ke account mein add karun?',
      te: 'Ye customer khata lo add cheyyali? Peru cheppandi.',
      'ta-IN': 'எந்த வாடிக்கையாளர் கணக்கில் இதைச் சேர்க்க வேண்டும்? வாடிக்கையாளர் பெயரைச் சொல்லுங்கள்.',
      'kn-IN': 'ಯಾವ ಗ್ರಾಹಕರ ಖಾತೆಗೆ ಇದನ್ನು ಸೇರಿಸಬೇಕು? ಗ್ರಾಹಕರ ಹೆಸರನ್ನು ಹೇಳಿ.',
      'ml-IN': 'ഏത് ഉപഭോക്താവിന്റെ അക്കൗണ്ടിലാണ് ഇത് ചേർക്കേണ്ടത്? ഉപഭോക്താവിന്റെ പേര് പറയൂ.',
      'mr-IN': 'हे कोणत्या ग्राहकाच्या खात्यात जोडायचे? ग्राहकाचे नाव सांगा.',
      'bn-IN': 'কোন গ্রাহকের খাতায় এটি যোগ করব? গ্রাহকের নাম বলুন।',
    });
  }

  if (first.field === 'totalAmount') {
    return pickLang(lang, {
      en: 'What is the total rupee amount? Please say the amount.',
      hi: 'Kitne rupaye hain? Kripya amount batayein.',
      te: 'Entha rupayalu? Dayachesi amount cheppandi.',
      'ta-IN': 'மொத்த தொகை எவ்வளவு? தயவுசெய்து தொகையைச் சொல்லுங்கள்.',
      'kn-IN': 'ಒಟ್ಟು ಹಣ ಎಷ್ಟು? ದಯವಿಟ್ಟು ಮೊತ್ತವನ್ನು ಹೇಳಿ.',
      'ml-IN': 'ആകെ തുക എത്രയാണ്? ദയവായി തുക പറയൂ.',
      'mr-IN': 'एकूण रक्कम किती आहे? कृपया रक्कम सांगा.',
      'bn-IN': 'মোট টাকার পরিমাণ কত? অনুগ্রহ করে পরিমাণ বলুন।',
    });
  }
  if (first.field === 'product') {
    return pickLang(lang, {
      en: 'Which product is this? Please say the product name like rice, sugar, oil, or milk.',
      hi: 'Kaun sa product hai? Jaise rice, sugar, oil ya milk batayein.',
      te: 'Ye product idi? Rice, sugar, oil leda milk lanti peru cheppandi.',
      'ta-IN': 'இது எந்தப் பொருள்? அரிசி, சர்க்கரை, எண்ணெய் அல்லது பால் போன்ற பொருளின் பெயரைச் சொல்லுங்கள்.',
      'kn-IN': 'ಇದು ಯಾವ ಉತ್ಪನ್ನ? ಅಕ್ಕಿ, ಸಕ್ಕರೆ, ಎಣ್ಣೆ ಅಥವಾ ಹಾಲಿನಂತಹ ಉತ್ಪನ್ನದ ಹೆಸರನ್ನು ಹೇಳಿ.',
      'ml-IN': 'ഏത് ഉൽപ്പന്നമാണിത്? അരി, പഞ്ചസാര, എണ്ണ അല്ലെങ്കിൽ പാൽ പോലുള്ള ഉൽപ്പന്നത്തിന്റെ പേര് പറയൂ.',
      'mr-IN': 'हे कोणते उत्पादन आहे? तांदूळ, साखर, तेल किंवा दूध यासारख्या वस्तूचे नाव सांगा.',
      'bn-IN': 'এটি কোন পণ্য? চাল, চিনি, তেল বা দুধের মতো পণ্যের নাম বলুন।',
    });
  }

  if (first.field === 'quantity') {
    return pickLang(lang, {
      en: 'How much quantity? Please say the number of bags, kilos, or packs.',
      hi: 'Kitni quantity hai? Jaise 2 kilo ya 1 bag batayein.',
      te: 'Entha quantity? Enni kg leda packets cheppandi.',
      'ta-IN': 'எவ்வளவு அளவு? கிலோ, பைகள் அல்லது பாக்கெட்டுகளின் எண்ணிக்கையைச் சொல்லுங்கள்.',
      'kn-IN': 'ಎಷ್ಟು ಪ್ರಮಾಣ? ಕಿಲೋ, ಚೀಲಗಳು ಅಥವಾ ಪ್ಯಾಕೆಟ್‌ಗಳ ಸಂಖ್ಯೆಯನ್ನು ಹೇಳಿ.',
      'ml-IN': 'എത്ര അളവ്? കിലോ, ബാഗുകൾ അല്ലെങ്കിൽ പാക്കറ്റുകളുടെ എണ്ണം പറയൂ.',
      'mr-IN': 'किती प्रमाण आहे? किलो, पिशव्या किंवा पॅकेटची संख्या सांगा.',
      'bn-IN': 'কত পরিমাণ? কিলো, ব্যাগ বা প্যাকেটের সংখ্যা বলুন।',
    });
  }

  return pickLang(lang, {
    en: 'I could not tell if this is a sale, udhaar, stock update, or expense. Please say it again with the item or amount.',
    hi: 'Mujhe clear samajh nahi aaya. Kya yeh sale, udhaar, stock ya kharcha hai? Item aur amount ke saath bolein.',
    te: 'Idi sale, appu, stock leda kharchu ani clear ga ledu. Item mariyu amount tho malli cheppandi.',
    'ta-IN': 'இது விற்பனையா, கடனா, ஸ்டாக் மாற்றமா அல்லது செலவா என்று புரியவில்லை. பொருள் அல்லது தொகையுடன் மீண்டும் சொல்லுங்கள்.',
    'kn-IN': 'ಇದು ಮಾರಾಟವೇ, ಸಾಲವೇ, ಸ್ಟಾಕ್ ಅಪ್‌ಡೇಟ್‌ವೇ ಅಥವಾ ಖರ್ಚೇ ಎಂದು ತಿಳಿಯಲಿಲ್ಲ. ಉತ್ಪನ್ನ ಅಥವಾ ಮೊತ್ತದೊಂದಿಗೆ ಮತ್ತೆ ಹೇಳಿ.',
    'ml-IN': 'ഇത് വിൽപ്പനയാണോ, കടമാണോ, സ്റ്റോക്ക് മാറ്റമാണോ, ചെലവാണോ എന്ന് മനസ്സിലായില്ല. ഉൽപ്പന്നമോ തുകയോ ചേർത്ത് വീണ്ടും പറയൂ.',
    'mr-IN': 'हे विक्री, उधारी, स्टॉक अपडेट की खर्च आहे हे समजले नाही. वस्तू किंवा रक्कम सांगून पुन्हा बोला.',
    'bn-IN': 'এটি বিক্রি, ধার, স্টক আপডেট নাকি খরচ তা বুঝতে পারিনি। পণ্য বা পরিমাণসহ আবার বলুন।',
  });
}

export function executeDraftAction(
  draft: ParsedTransactionDraft,
  state: ShopState,
  lang: VoiceLanguage,
  allowNegativeStock = false
): {
  ok: boolean;
  nextState?: ShopState;
  savedBillId?: string;
  replyText: string;
  error?: string;
} {
  if (draft.intent === 'sale') {
    const total = roundMoney(draft.totalAmount || 0);
    const cash = roundMoney(draft.cashPaid ?? total);
    const udhaar = roundMoney(draft.udhaarAmount ?? Math.max(0, total - cash));
    const saleItems: SaleLineItem[] = [];

    for (const item of draft.items) {
      const prod = state.products.find((p) => p.id === item.productId);
      if (!prod || !item.quantity || item.quantity <= 0) {
        const msg = pickLang(lang, {
          en: 'Invalid product or quantity.',
          hi: 'Product ya quantity sahi nahi hai.',
          te: 'Product leda quantity sarigga ledu.',
          'ta-IN': 'பொருள் அல்லது அளவு தவறாக உள்ளது.',
          'kn-IN': 'ಉತ್ಪನ್ನ ಅಥವಾ ಪ್ರಮಾಣ ಸರಿಯಾಗಿಲ್ಲ.',
          'ml-IN': 'ഉൽപ്പന്നമോ അളവോ ശരിയല്ല.',
          'mr-IN': 'उत्पादन किंवा प्रमाण योग्य नाही.',
          'bn-IN': 'পণ্য বা পরিমাণ সঠিক নয়।',
        });
        return { ok: false, replyText: msg, error: 'Invalid product or quantity.' };
      }
      const unitPrice = item.unitPrice ?? prod.sellingPrice;
      saleItems.push({
        productId: prod.id,
        productName: prod.name,
        unit: prod.unit,
        quantity: item.quantity,
        unitPrice,
        purchaseCostPerUnit: prod.purchasePrice,
        lineTotal: item.lineTotal ?? roundMoney(item.quantity * unitPrice),
      });
    }

    const method: PaymentMethod =
      udhaar > 0 && cash > 0
        ? 'split'
        : udhaar > 0
          ? 'credit'
          : draft.paymentMethod === 'upi'
            ? 'upi'
            : 'cash';

    const res = commitConfirmedSale(state, {
      submissionToken: draft.draftId,
      customerId: draft.customerId,
      customerName: draft.customerName || 'Walk-in Customer',
      items: saleItems,
      totalAmount: total,
      cashPaid: cash,
      udhaarAmount: udhaar,
      paymentMethod: method,
      source: 'voice',
      originalTranscript: draft.originalTranscript,
      parsedSummary: `Sale ₹${formatRupeePlain(total)} · Cash ₹${formatRupeePlain(cash)} · Udhaar ₹${formatRupeePlain(udhaar)}`,
      allowNegativeStock,
    });

    if (!res.ok) {
      const msg = pickLang(lang, {
        en: 'Could not save sale.',
        hi: 'Sale save nahi ho saki.',
        te: 'Sale save cheyalekapoyamu.',
        'ta-IN': 'விற்பனையை சேமிக்க முடியவில்லை.',
        'kn-IN': 'ಮಾರಾಟವನ್ನು ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        'ml-IN': 'വിൽപ്പന സംരക്ഷിക്കാൻ കഴിഞ്ഞില്ല.',
        'mr-IN': 'विक्री सेव्ह करता आली नाही.',
        'bn-IN': 'বিক্রয় সংরক্ষণ করা যায়নি।',
      });
      return { ok: false, replyText: res.error || msg, error: res.error };
    }

    const billId = res.state.sales[0]?.billId;
    const invoiceNumber = res.state.sales[0]?.invoiceNumber || billId || '';
    return {
      ok: true,
      nextState: res.state,
      savedBillId: billId,
      replyText: pickLang(lang, {
        en: `Done! Sale saved and bill ${invoiceNumber} generated for ₹${formatRupeePlain(total)}.`,
        hi: `Done! Sale save ho gayi. Bill ${invoiceNumber} (${formatRupeePlain(total)} rupaye) ban gaya hai.`,
        te: `Done! Sale save ayindi. Bill ${invoiceNumber} (${formatRupeePlain(total)} rupayalu) tayarayindi.`,
        'ta-IN': `விற்பனை சேமிக்கப்பட்டது! பில் ${invoiceNumber} உருவாக்கப்பட்டது. மொத்தம் ₹${formatRupeePlain(total)}.`,
        'kn-IN': `ಮಾರಾಟವನ್ನು ಉಳಿಸಲಾಗಿದೆ! ಬಿಲ್ ${invoiceNumber} ರಚಿಸಲಾಗಿದೆ. ಒಟ್ಟು ₹${formatRupeePlain(total)}.`,
        'ml-IN': `വിൽപ്പന സേവ് ചെയ്തു! ബിൽ ${invoiceNumber} സൃഷ്ടിച്ചു. ആകെ ₹${formatRupeePlain(total)}.`,
        'mr-IN': `विक्री सेव्ह झाली! बिल ${invoiceNumber} तयार झाले. एकूण ₹${formatRupeePlain(total)}.`,
        'bn-IN': `বিক্রি সংরক্ষিত হয়েছে! বিল ${invoiceNumber} তৈরি হয়েছে। মোট ₹${formatRupeePlain(total)}.`,
      }),
    };
  }

  if (draft.intent === 'udhaar_add') {
    const amt = roundMoney(draft.totalAmount || 0);
    const res = commitConfirmedSale(state, {
      submissionToken: draft.draftId,
      customerId: draft.customerId,
      customerName: draft.customerName,
      items: [{
        productId: 'general_credit',
        productName: 'Assorted Kirana Credit',
        unit: 'entry',
        quantity: 1,
        unitPrice: amt,
        purchaseCostPerUnit: 0,
        lineTotal: amt,
      }],
      totalAmount: amt,
      cashPaid: 0,
      udhaarAmount: amt,
      paymentMethod: 'credit',
      source: 'voice',
      originalTranscript: draft.originalTranscript,
      parsedSummary: `Direct Udhaar ₹${formatRupeePlain(amt)}`,
      allowNegativeStock: true,
    });
    if (!res.ok) {
      const msg = pickLang(lang, {
        en: 'Could not add udhaar.', hi: 'Udhaar add nahi ho saka.', te: 'Udhaar add cheyalekapoyamu.',
        'ta-IN': 'கடனை சேர்க்க முடியவில்லை.', 'kn-IN': 'ಬಾಕಿಯನ್ನು ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        'ml-IN': 'കടം ചേർക്കാൻ കഴിഞ്ഞില്ല.', 'mr-IN': 'उधारी जोडता आली नाही.', 'bn-IN': 'বাকি যোগ করা যায়নি।',
      });
      return { ok: false, replyText: res.error || msg, error: res.error };
    }
    const billId = res.state.sales[0]?.billId;
    return {
      ok: true,
      nextState: res.state,
      savedBillId: billId,
      replyText: pickLang(lang, {
        en: `Done! ₹${formatRupeePlain(amt)} udhaar successfully added to ${draft.customerName}'s account.`,
        hi: `Done! ${draft.customerName} ka ${formatRupeePlain(amt)} rupaye udhaar successfully add ho gaya.`,
        te: `Done! ${draft.customerName} khata lo ${formatRupeePlain(amt)} rupayalu appu successfully add ayindi.`,
        'ta-IN': `Done! ${draft.customerName} கணக்கில் ₹${formatRupeePlain(amt)} கடன் சேர்க்கப்பட்டது.`,
        'kn-IN': `Done! ${draft.customerName} ಅವರ ಖಾತೆಗೆ ₹${formatRupeePlain(amt)} ಸಾಲವನ್ನು ಸೇರಿಸಲಾಗಿದೆ.`,
        'ml-IN': `Done! ${draft.customerName} ന്റെ അക്കൗണ്ടിൽ ₹${formatRupeePlain(amt)} കടം ചേർത്തു.`,
        'mr-IN': `Done! ${draft.customerName} यांच्या खात्यात ₹${formatRupeePlain(amt)} उधारी जोडली.`,
        'bn-IN': `Done! ${draft.customerName} এর খাতায় ₹${formatRupeePlain(amt)} ধার যোগ করা হয়েছে।`,
      }),
    };
  }

  if (draft.intent === 'repayment') {
    const cust = state.customers.find(
      (c) => c.id === draft.customerId || c.name.toLowerCase() === draft.customerName.trim().toLowerCase()
    );
    if (!cust) {
      const msg = pickLang(lang, {
        en: 'Customer not found.', hi: 'Customer nahi mila.', te: 'Customer dorakaledu.',
        'ta-IN': 'வாடிக்கையாளர் கிடைக்கவில்லை.', 'kn-IN': 'ಗ್ರಾಹಕರು ಕಂಡುಬಂದಿಲ್ಲ.',
        'ml-IN': 'ഉപഭോക്താവിനെ കണ്ടെത്താനായില്ല.', 'mr-IN': 'ग्राहक सापडला नाही.', 'bn-IN': 'গ্রাহক পাওয়া যায়নি।',
      });
      return { ok: false, replyText: msg, error: 'Customer not found.' };
    }
    const amt = roundMoney(draft.totalAmount || 0);
    const res = commitConfirmedRepayment(state, {
      submissionToken: draft.draftId,
      customerId: cust.id,
      amount: amt,
      paymentMethod: draft.paymentMethod === 'upi' ? 'upi' : 'cash',
      notes: 'Recorded via Voice Assistant',
      source: 'voice',
      originalTranscript: draft.originalTranscript,
    });
    if (!res.ok) {
      const msg = pickLang(lang, {
        en: 'Could not record repayment.', hi: 'Repayment record nahi ho saka.', te: 'Repayment record cheyalekapoyamu.',
        'ta-IN': 'திருப்பிச் செலுத்திய தொகையை பதிவு செய்ய முடியவில்லை.', 'kn-IN': 'ಮರುಪಾವತಿಯನ್ನು ದಾಖಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        'ml-IN': 'തിരിച്ചടവ് രേഖപ്പെടുത്താൻ കഴിഞ്ഞില്ല.', 'mr-IN': 'परतफेड नोंदवता आली नाही.', 'bn-IN': 'পরিশোধ নথিভুক্ত করা যায়নি।',
      });
      return { ok: false, replyText: res.error || msg, error: res.error };
    }
    const updatedCust = res.state.customers.find((c) => c.id === cust.id);
    return {
      ok: true,
      nextState: res.state,
      replyText: pickLang(lang, {
        en: `Done! ₹${formatRupeePlain(amt)} payment from ${cust.name} recorded. Remaining balance is ₹${formatRupeePlain(updatedCust?.outstandingUdhaar || 0)}.`,
        hi: `Done! ${cust.name} ka ${formatRupeePlain(amt)} rupaye payment record ho gaya. Ab ${formatRupeePlain(updatedCust?.outstandingUdhaar || 0)} rupaye baaki hai.`,
        te: `Done! ${cust.name} nundi ${formatRupeePlain(amt)} rupayalu payment record ayindi. Migilina baaki ${formatRupeePlain(updatedCust?.outstandingUdhaar || 0)} rupayalu.`,
        'ta-IN': `Done! ${cust.name} இடமிருந்து ₹${formatRupeePlain(amt)} பணம் பெறப்பட்டது. மீதமுள்ள கடன் ₹${formatRupeePlain(updatedCust?.outstandingUdhaar || 0)}.`,
        'kn-IN': `Done! ${cust.name} ಅವರಿಂದ ₹${formatRupeePlain(amt)} ಪಾವತಿ ದಾಖಲಿಸಲಾಗಿದೆ. ಉಳಿದ ಬಾಕಿ ₹${formatRupeePlain(updatedCust?.outstandingUdhaar || 0)}.`,
        'ml-IN': `Done! ${cust.name} ൽ നിന്ന് ₹${formatRupeePlain(amt)} പേയ്‌മെന്റ് രേഖപ്പെടുത്തി. ബാക്കി തുക ₹${formatRupeePlain(updatedCust?.outstandingUdhaar || 0)}.`,
        'mr-IN': `Done! ${cust.name} यांच्याकडून ₹${formatRupeePlain(amt)} पेमेंट नोंदवले. उर्वरित बाकी ₹${formatRupeePlain(updatedCust?.outstandingUdhaar || 0)}.`,
        'bn-IN': `Done! ${cust.name} এর কাছ থেকে ₹${formatRupeePlain(amt)} পেমেন্ট নথিভুক্ত হয়েছে। বাকি ধার ₹${formatRupeePlain(updatedCust?.outstandingUdhaar || 0)}.`,
      }),
    };
  }
  if (draft.intent === 'purchase') {
    const item = draft.items[0];
    if (!item || !item.productId || !item.quantity) {
      const msg = pickLang(lang, {
        en: 'Product or quantity missing.', hi: 'Product ya quantity missing hai.', te: 'Product leda quantity ledu.',
        'ta-IN': 'பொருள் அல்லது அளவு குறிப்பிடப்படவில்லை.', 'kn-IN': 'ಉತ್ಪನ್ನ ಅಥವಾ ಪ್ರಮಾಣ ನೀಡಿಲ್ಲ.',
        'ml-IN': 'ഉൽപ്പന്നമോ അളവോ നൽകിയിട്ടില്ല.', 'mr-IN': 'उत्पादन किंवा प्रमाण दिलेले नाही.', 'bn-IN': 'পণ্য বা পরিমাণ দেওয়া হয়নি।',
      });
      return { ok: false, replyText: msg, error: 'Missing product.' };
    }
    const amt = roundMoney(draft.totalAmount || 0);
    const res = commitConfirmedPurchase(state, {
      submissionToken: draft.draftId, supplierName: draft.supplierName || 'Wholesale Supplier',
      productId: item.productId, quantity: item.quantity, totalCost: amt,
      notes: 'Recorded via Voice Assistant', source: 'voice', originalTranscript: draft.originalTranscript,
    });
    if (!res.ok) {
      const msg = pickLang(lang, {
        en: 'Could not record purchase.', hi: 'Purchase record nahi ho saka.', te: 'Purchase record cheyalekapoyamu.',
        'ta-IN': 'கொள்முதலை பதிவு செய்ய முடியவில்லை.', 'kn-IN': 'ಖರೀದಿಯನ್ನು ದಾಖಲಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        'ml-IN': 'വാങ്ങൽ രേഖപ്പെടുത്താൻ കഴിഞ്ഞില്ല.', 'mr-IN': 'खरेदी नोंदवता आली नाही.', 'bn-IN': 'ক্রয় নথিভুক্ত করা যায়নি।',
      });
      return { ok: false, replyText: res.error || msg, error: res.error };
    }
    return {
      ok: true, nextState: res.state,
      replyText: pickLang(lang, {
        en: `Done! Added ${item.quantity} ${item.unit} ${item.productName} to inventory for ₹${formatRupeePlain(amt)}.`,
        hi: `Done! ${item.quantity} ${item.productName} stock mein add ho gaya hai.`,
        te: `Done! ${item.quantity} ${item.unit} ${item.productName} stock lo add ayindi.`,
        'ta-IN': `Done! ${item.quantity} ${item.unit} ${item.productName} ₹${formatRupeePlain(amt)}க்கு இருப்பில் சேர்க்கப்பட்டது.`,
        'kn-IN': `Done! ${item.quantity} ${item.unit} ${item.productName} ₹${formatRupeePlain(amt)} ಗೆ ಸ್ಟಾಕ್‌ಗೆ ಸೇರಿಸಲಾಗಿದೆ.`,
        'ml-IN': `Done! ${item.quantity} ${item.unit} ${item.productName} ₹${formatRupeePlain(amt)} ന് സ്റ്റോക്കിൽ ചേർത്തു.`,
        'mr-IN': `Done! ${item.quantity} ${item.unit} ${item.productName} ₹${formatRupeePlain(amt)} साठी स्टॉकमध्ये जोडले.`,
        'bn-IN': `Done! ${item.quantity} ${item.unit} ${item.productName} ₹${formatRupeePlain(amt)} দিয়ে স্টকে যোগ করা হয়েছে।`,
      }),
    };
  }

  if (draft.intent === 'expense') {
    const amt = roundMoney(draft.totalAmount || 0);
    const res = commitConfirmedExpense(state, {
      submissionToken: draft.draftId, category: draft.expenseCategory, amount: amt,
      notes: draft.notes || draft.originalTranscript, source: 'voice', originalTranscript: draft.originalTranscript,
    });
    if (!res.ok) {
      const msg = pickLang(lang, {
        en: 'Could not save expense.', hi: 'Expense save nahi ho saka.', te: 'Expense save cheyalekapoyamu.',
        'ta-IN': 'செலவை சேமிக்க முடியவில்லை.', 'kn-IN': 'செலவை ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        'ml-IN': 'ചെലവ് സംരക്ഷിക്കാൻ കഴിഞ്ഞില്ല.', 'mr-IN': 'खर्च सेव्ह करता आला नाही.', 'bn-IN': 'খরচ সংরক্ষণ করা যায়নি।',
      });
      return { ok: false, replyText: res.error || msg, error: res.error };
    }
    return {
      ok: true, nextState: res.state,
      replyText: pickLang(lang, {
        en: `Done! ${draft.expenseCategory} expense of ₹${formatRupeePlain(amt)} saved.`,
        hi: `Done! ${draft.expenseCategory} ka ${formatRupeePlain(amt)} rupaye kharcha save ho gaya.`,
        te: `Done! ${draft.expenseCategory} kharchu ${formatRupeePlain(amt)} rupayalu save ayindi.`,
        'ta-IN': `Done! ₹${formatRupeePlain(amt)} ${draft.expenseCategory} செலவு சேமிக்கப்பட்டது.`,
        'kn-IN': `Done! ₹${formatRupeePlain(amt)} ${draft.expenseCategory} ಖರ್ಚು ಉಳಿಸಲಾಗಿದೆ.`,
        'ml-IN': `Done! ₹${formatRupeePlain(amt)} ${draft.expenseCategory} ചെലവ് സേവ് ചെയ്തു.`,
        'mr-IN': `Done! ₹${formatRupeePlain(amt)} ${draft.expenseCategory} खर्च सेव्ह झाला.`,
        'bn-IN': `Done! ₹${formatRupeePlain(amt)} ${draft.expenseCategory} খরচ সংরক্ষণ করা হয়েছে।`,
      }),
    };
  }

  if (draft.intent === 'stock_adjust') {
    const item = draft.items[0];
    if (!item || !item.productId || !item.quantity) {
      const msg = pickLang(lang, {
        en: 'Product or quantity missing.', hi: 'Product ya quantity missing hai.', te: 'Product leda quantity ledu.',
        'ta-IN': 'பொருள் அல்லது அளவு குறிப்பிடப்படவில்லை.', 'kn-IN': 'ಉತ್ಪನ್ನ ಅಥವಾ ಪ್ರಮಾಣ ನೀಡಿಲ್ಲ.',
        'ml-IN': 'ഉൽപ്പന്നമോ അളവോ നൽകിയിട്ടില്ല.', 'mr-IN': 'उत्पादन किंवा प्रमाण दिलेले नाही.', 'bn-IN': 'পণ্য বা পরিমাণ দেওয়া হয়নি।',
      });
      return { ok: false, replyText: msg, error: 'Missing product.' };
    }
    const delta = draft.stockDeltaDirection === 'deduct' ? -item.quantity : item.quantity;
    const res = adjustProductStock(state, item.productId, delta, `Voice update: ${draft.originalTranscript}`, allowNegativeStock);
    if (!res.ok) {
      const msg = pickLang(lang, {
        en: 'Could not update stock.', hi: 'Stock update nahi ho saka.', te: 'Stock update cheyalekapoyamu.',
        'ta-IN': 'இருப்பை புதுப்பிக்க முடியவில்லை.', 'kn-IN': 'ಸ್ಟಾಕ್ ನವೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        'ml-IN': 'സ്റ്റോക്ക് പുതുക്കാൻ കഴിഞ്ഞില്ല.', 'mr-IN': 'स्टॉक अपडेट करता आला नाही.', 'bn-IN': 'স্টক আপডেট করা যায়নি।',
      });
      return { ok: false, replyText: res.error || msg, error: res.error };
    }
    const updatedProd = res.state.products.find((p) => p.id === item.productId);
    return {
      ok: true, nextState: res.state,
      replyText: pickLang(lang, {
        en: `Done! ${item.productName} stock updated to ${updatedProd?.stock} ${item.unit}.`,
        hi: `Done! ${item.productName} ka stock update hokar ${updatedProd?.stock} ${item.unit} ho gaya hai.`,
        te: `Done! ${item.productName} stock ${updatedProd?.stock} ${item.unit} ki update ayindi.`,
        'ta-IN': `Done! ${item.productName} இருப்பு ${updatedProd?.stock} ${item.unit} ஆக புதுப்பிக்கப்பட்டது.`,
        'kn-IN': `Done! ${item.productName} ಸ್ಟಾಕ್ ${updatedProd?.stock} ${item.unit} ಗೆ ನವೀಕರಿಸಲಾಗಿದೆ.`,
        'ml-IN': `Done! ${item.productName} സ്റ്റോക്ക് ${updatedProd?.stock} ${item.unit} ആയി പുതുക്കി.`,
        'mr-IN': `Done! ${item.productName} चा स्टॉक ${updatedProd?.stock} ${item.unit} झाला.`,
        'bn-IN': `Done! ${item.productName} এর স্টক ${updatedProd?.stock} ${item.unit} এ আপডেট হয়েছে।`,
      }),
    };
  }

  if (draft.intent === 'product_add') {
    const price = roundMoney(draft.totalAmount || 0);
    const name = draft.newProductName?.trim() || '';
    const unit = draft.newProductUnit || 'kg';
    const res = upsertProduct(state, {
      name, aliases: [name.toLowerCase()], unit, stock: 0,
      purchasePrice: roundMoney(price * 0.85), sellingPrice: price, lowStockThreshold: 5,
    });
    if (!res.ok) {
      const msg = pickLang(lang, {
        en: 'Could not add product.', hi: 'Product add nahi ho saka.', te: 'Product add cheyalekapoyamu.',
        'ta-IN': 'புதிய பொருளை சேர்க்க முடியவில்லை.', 'kn-IN': 'ಹೊಸ ಉತ್ಪನ್ನವನ್ನು ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
        'ml-IN': 'പുതിയ ഉൽപ്പന്നം ചേർക്കാൻ കഴിഞ്ഞില്ല.', 'mr-IN': 'नवीन उत्पादन जोडता आले नाही.', 'bn-IN': 'নতুন পণ্য যোগ করা যায়নি।',
      });
      return { ok: false, replyText: res.error || msg, error: res.error };
    }
    return {
      ok: true, nextState: res.state,
      replyText: pickLang(lang, {
        en: `Done! Added ${name} to your shop inventory at ₹${formatRupeePlain(price)} per ${unit}.`,
        hi: `Done! Naya product ${name} ${formatRupeePlain(price)} rupaye per ${unit} add ho gaya.`,
        te: `Done! Kotta product ${name} ${formatRupeePlain(price)} rupayalatho inventory lo add ayindi.`,
        'ta-IN': `Done! ${name} புதிய பொருளாக ${unit}க்கு ₹${formatRupeePlain(price)} விலையில் சேர்க்கப்பட்டது.`,
        'kn-IN': `Done! ${name} ಹೊಸ ಉತ್ಪನ್ನವಾಗಿ ${unit} ಗೆ ₹${formatRupeePlain(price)} ಬೆಲೆಯಲ್ಲಿ ಸೇರಿಸಲಾಗಿದೆ.`,
        'ml-IN': `Done! ${name} പുതിയ ഉൽപ്പന്നമായി ${unit} ന് ₹${formatRupeePlain(price)} വിലയിൽ ചേർത്തു.`,
        'mr-IN': `Done! ${name} नवीन उत्पादन म्हणून ${unit} ला ₹${formatRupeePlain(price)} दराने जोडले.`,
        'bn-IN': `Done! ${name} নতুন পণ্য হিসেবে ${unit} প্রতি ₹${formatRupeePlain(price)} দামে যোগ করা হয়েছে।`,
      }),
    };
  }

  const unsupported = pickLang(lang, {
    en: 'Unsupported action.', hi: 'Yeh action support nahi hota.', te: 'Ee action support cheyyadu.',
    'ta-IN': 'இந்த செயல் ஆதரிக்கப்படவில்லை.', 'kn-IN': 'ಈ ಕ್ರಿಯೆಗೆ ಬೆಂಬಲವಿಲ್ಲ.',
    'ml-IN': 'ഈ പ്രവർത്തനം പിന്തുണയ്ക്കുന്നില്ല.', 'mr-IN': 'ही कृती समर्थित नाही.', 'bn-IN': 'এই কাজটি সমর্থিত নয়।',
  });
  return { ok: false, replyText: unsupported, error: 'Unsupported action.' };
}

export function processConversationalInput(
  rawInput: string,
  lang: VoiceLanguage,
  state: ShopState,
  context: ConversationContext
): ConversationTurnResult {
  const input = rawInput.trim();
  if (!input) {
    const msg = pickLang(lang, {
  en: 'Okay, cancelled. Nothing was saved.',
  hi: 'Theek hai, cancel kar diya. Kuch save nahi hua.',
  te: 'Sare, cancel chesanu. Emi save avvaledu.',
  'ta-IN': 'சரி, ரத்து செய்யப்பட்டது. எதுவும் சேமிக்கப்படவில்லை.',
  'kn-IN': 'ಸರಿ, ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ. ಏನೂ ಉಳಿಸಲಾಗಿಲ್ಲ.',
  'ml-IN': 'ശരി, റദ്ദാക്കി. ഒന്നും സംരക്ഷിച്ചിട്ടില്ല.',
  'mr-IN': 'ठीक आहे, रद्द केले. काहीही जतन केलेले नाही.',
  'bn-IN': 'ঠিক আছে, বাতিল করা হয়েছে। কিছুই সংরক্ষণ করা হয়নি।',
});
    return {
      replyText: msg,
      spokenText: msg,
      nextContext: context,
      awaitingConfirmation: false,
      awaitingClarification: false,
      statusTag: 'Waiting',
    };
  }

  // MEMORY COMMANDS MUST TAKE PRIORITY over any pending transaction draft.
  // Otherwise a shop-memory sentence spoken while a sale is awaiting confirmation
  // is incorrectly treated as a reply to the Sale & Bill form.
  const effectiveLang = detectUtteranceLanguage(input, lang);
  const memoryResult = handleMemoryCommand(input, effectiveLang, state);
  if (memoryResult.handled) {
    return {
      replyText: memoryResult.replyText,
      spokenText: memoryResult.spokenText,
      // A memory command is a separate action; do not leave an old transaction
      // draft active and accidentally attach the next utterance to it.
      nextContext: { ...context, pendingDraft: null },
      nextState: memoryResult.nextState,
      awaitingConfirmation: false,
      awaitingClarification: false,
      statusTag: memoryResult.statusTag,
      responseLanguage: memoryResult.language,
    };
  }
  
  // 1. Handle active pending draft (AWAITING_CONFIRMATION or Clarification)
  if (context.pendingDraft) {
    // Check explicit negative / cancellation FIRST
    if (isNegativeCancellation(input)) {
      const stopped = /^(stop|stop it|stop listening|band karo|ruko|apeyyi|நிறுத்து|நிறுத்துங்கள்|ನಿಲ್ಲಿಸು|ನಿಲ್ಲಿಸಿ|നിർത്തുക|थांबा|বন্ধ করো|বন্ধ করুন)$/i.test(input.trim());
      return {
        replyText: msg,
        spokenText: msg,
        nextContext: { ...context, pendingDraft: null },
        awaitingConfirmation: false,
        awaitingClarification: false,
        shouldStopSession: stopped,
        statusTag: 'Cancelled',
      };
    }

    // State: AWAITING_CONFIRMATION (all required fields present)
    if (context.pendingDraft.clarifications.length === 0) {
      // Prevent duplicate saving of the exact same draftId
      if (context.savedDraftIds.includes(context.pendingDraft.draftId)) {
        const alreadyMsg = pickLang(lang, {
          en: 'That transaction is already saved. What would you like to do next?',
          hi: 'Yeh transaction pehle hi save ho chuka hai. Agla kaam batayein.',
          te: 'Ee transaction mundugane save ayindi. Taruvata em cheyyali?',
        });
        return {
          replyText: alreadyMsg,
          spokenText: alreadyMsg,
          nextContext: { ...context, pendingDraft: null },
          awaitingConfirmation: false,
          awaitingClarification: false,
          statusTag: 'Ready',
        };
      }

      if (isAffirmativeConfirmation(input)) {
        const exec = executeDraftAction(context.pendingDraft, state, lang, false);
        if (!exec.ok) {
          return {
            replyText: exec.replyText,
            spokenText: exec.replyText,
            nextContext: context,
            awaitingConfirmation: true,
            awaitingClarification: false,
            statusTag: 'Validation Error',
            error: exec.error,
          };
        }
        return {
          replyText: exec.replyText,
          spokenText: exec.replyText,
          nextContext: {
            ...context,
            pendingDraft: null,
            savedDraftIds: [...context.savedDraftIds.slice(-30), context.pendingDraft.draftId],
            lastCustomerName: context.pendingDraft.customerName || context.lastCustomerName,
          },
          nextState: exec.nextState,
          savedBillId: exec.savedBillId,
          awaitingConfirmation: false,
          awaitingClarification: false,
          statusTag: 'Saved',
        };
      }

      // If user said an unrelated phrase while AWAITING_CONFIRMATION:
      // NEVER ask the exact same confirmation question again if already prompted,
      // and NEVER create a duplicate transaction. Gently ask for Yes/Cancel or check if it's a query!
      const queryWhilePending = detectQueryReply(input, lang, state, context);
      if (queryWhilePending) {
        return {
          replyText: queryWhilePending.replyText,
          spokenText: queryWhilePending.spokenText,
          // Keep pendingDraft intact in case they still tap Confirm, or let them confirm
          nextContext: queryWhilePending.nextContext,
          awaitingConfirmation: true,
          awaitingClarification: false,
          statusTag: queryWhilePending.statusTag,
        };
      }

      const clarifyConfirmMsg = pickLang(lang, {
        en: 'Please say Yes to save, or Cancel to discard this pending entry.',
        hi: 'Save karne ke liye Haan bolein, ya cancel karne ke liye Nahi bolein.',
        te: 'Save cheyyadaniki Avunu ani, leda cancel cheyyadaniki Vaddu ani cheppandi.',
      });
      return {
        replyText: clarifyConfirmMsg,
        spokenText: clarifyConfirmMsg,
        nextContext: context,
        awaitingConfirmation: true,
        awaitingClarification: false,
        statusTag: 'Awaiting Confirmation',
      };
    }
    // State: Clarification follow-up (missing customer/amount/product)
    if (context.pendingDraft.clarifications.length > 0) {
      const mergedTranscript = `${context.pendingDraft.originalTranscript} ${input}`.trim();
      const reparsed = parseVoiceTransaction(
        mergedTranscript,
        lang,
        state.products,
        state.customers
      );

      if (reparsed.intent === 'unknown' && context.pendingDraft.intent !== 'unknown') {
        reparsed.intent = context.pendingDraft.intent;
      }

      if (reparsed.clarifications.length === 0) {
        // Single confirmation rule: only ask confirmation once for this draft
        const confirmMsg = buildConfirmationPrompt(reparsed, lang);
        return {
          replyText: confirmMsg,
          spokenText: confirmMsg,
          nextContext: {
            ...context,
            pendingDraft: reparsed,
            confirmedPromptedDraftIds: [
              ...context.confirmedPromptedDraftIds.slice(-30),
              reparsed.draftId,
            ],
            lastCustomerName: reparsed.customerName || context.lastCustomerName,
          },
          awaitingConfirmation: true,
          awaitingClarification: false,
          statusTag: 'Awaiting Confirmation',
        };
      }

      const queryCheck = detectQueryReply(input, lang, state, context);
      if (queryCheck) {
        return {
          replyText: queryCheck.replyText,
          spokenText: queryCheck.spokenText,
          nextContext: { ...queryCheck.nextContext, pendingDraft: null },
          awaitingConfirmation: false,
          awaitingClarification: false,
          statusTag: queryCheck.statusTag,
        };
      }

      const clarMsg = buildClarificationPrompt(reparsed, lang);
      return {
        replyText: clarMsg,
        spokenText: clarMsg,
        nextContext: { ...context, pendingDraft: reparsed },
        awaitingConfirmation: false,
        awaitingClarification: true,
        statusTag: 'Clarification Needed',
      };
    }
  }

  // 2. If IDLE and user says "stop"
  if (/^(stop|stop listening|band karo|apeyyi)$/i.test(input)) {
    const msg = pickLang(lang, {
      en: 'Stopped listening.',
      hi: 'Listening band kar di hai.',
      te: 'Listening apesaamu.',
    });
    return {
      replyText: msg,
      spokenText: msg,
      nextContext: context,
      awaitingConfirmation: false,
      awaitingClarification: false,
      shouldStopSession: true,
      statusTag: 'Stopped',
    };
  }

  // If IDLE and no pending transaction, ignore stray yes/no confirmations cleanly
  if (isAffirmativeConfirmation(input) || isNegativeCancellation(input)) {
    const msg = pickLang(lang, {
      en: 'No pending transaction right now. Tell me a sale, udhaar, stock update, or question.',
      hi: 'Abhi koi transaction pending nahi hai. Koi naya sale, udhaar ya sawaal bolein.',
      te: 'Prastutam emi pending ledu. Kotta sale, appu leda prasna cheppandi.',
    });
    return {
      replyText: msg,
      spokenText: msg,
      nextContext: context,
      awaitingConfirmation: false,
      awaitingClarification: false,
      statusTag: 'Ready',
    };
  }

  // 3. Check if it's a read-only Shop Query
  const queryHit = detectQueryReply(input, effectiveLang, state, context);
  if (queryHit) {
    return {
      replyText: queryHit.replyText,
      spokenText: queryHit.spokenText,
      nextContext: { ...queryHit.nextContext, pendingDraft: null },
      awaitingConfirmation: false,
      awaitingClarification: false,
      statusTag: queryHit.statusTag,
      responseLanguage: effectiveLang,
    };
  }

  // 5. Parse as a new Shop Transaction / Action
  const draft = parseVoiceTransaction(input, effectiveLang, state.products, state.customers);

  if (draft.clarifications.length > 0) {
    const clarMsg = buildClarificationPrompt(draft, effectiveLang);
    return {
      replyText: clarMsg,
      spokenText: clarMsg,
      nextContext: {
        ...context,
        pendingDraft: draft,
        lastCustomerName: draft.customerName || context.lastCustomerName,
      },
      awaitingConfirmation: false,
      awaitingClarification: true,
      statusTag: 'Clarification Needed',
      responseLanguage: effectiveLang,
    };
  }

  const confirmMsg = buildConfirmationPrompt(draft, effectiveLang);
  return {
    replyText: confirmMsg,
    spokenText: confirmMsg,
    nextContext: {
      ...context,
      pendingDraft: draft,
      confirmedPromptedDraftIds: [...context.confirmedPromptedDraftIds.slice(-30), draft.draftId],
      lastCustomerName: draft.customerName || context.lastCustomerName,
    },
    awaitingConfirmation: true,
    awaitingClarification: false,
    statusTag: 'Confirm Transaction',
    responseLanguage: effectiveLang,
  };
}
