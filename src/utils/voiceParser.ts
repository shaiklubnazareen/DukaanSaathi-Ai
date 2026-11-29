import {
  ClarificationNeed,
  Customer,
  ExpenseCategory,
  ParsedIntentType,
  ParsedSaleItemDraft,
  ParsedTransactionDraft,
  PaymentMethod,
  Product,
  VoiceLanguage,
} from '../types';
import { makeId, roundMoney } from './format';

const NUMBER_WORDS: Record<string, number> = {
  // English
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  hundred: 100,
  half: 0.5,
  // Hindi (Romanized + Devanagari)
  ek: 1,
  do: 2,
  teen: 3,
  char: 4,
  chaar: 4,
  paanch: 5,
  panch: 5,
  chhe: 6,
  saat: 7,
  aath: 8,
  nau: 9,
  das: 10,
  एक: 1,
  दो: 2,
  तीन: 3,
  चार: 4,
  पांच: 5,
  पाँच: 5,
  छह: 6,
  सात: 7,
  आठ: 8,
  नौ: 9,
  दस: 10,
  // Telugu (Romanized + Telugu script)
  okati: 1,
  oka: 1,
  rendu: 2,
  moodu: 3,
  naalugu: 4,
  nalugu: 4,
  aidu: 5,
  aaru: 6,
  edu: 7,
  enimidi: 8,
  tommidi: 9,
  padi: 10,
  ఒకటి: 1,
  ఒక: 1,
  రెండు: 2,
  మూడు: 3,
  నాలుగు: 4,
  ఐదు: 5,
  ఆరు: 6,
  ఏడు: 7,
  ఎనిమిది: 8,
  పది: 10,
};

const EXPENSE_KEYWORDS: { category: ExpenseCategory; terms: string[] }[] = [
  { category: 'Rent', terms: ['rent', 'kiraya', 'badige', 'కిరాయి', 'किराया'] },
  {
    category: 'Electricity',
    terms: ['electricity', 'current', 'power bill', 'bijli', 'బిజிலి', 'కరెంట్', 'बिजली'],
  },
  {
    category: 'Transport',
    terms: ['transport', 'auto', 'delivery', 'petrol', 'diesel', 'freight', 'bhada', 'కిరాయి ఆటో', 'भाड़ा'],
  },
  { category: 'Staff', terms: ['staff', 'salary', 'helper', 'wages', 'జీతం', 'वेतन'] },
  { category: 'Maintenance', terms: ['repair', 'maintenance', 'cleaning', 'cleaning', 'marammat'] },
];

const REPAYMENT_KEYWORDS = [
  'repay',
  'repayment',
  'settled',
  'settle',
  'cleared',
  'clear udhaar',
  'paid udhaar',
  'udhaar paid',
  'udhar paid',
  'credit payment',
  'returned',
  'gave back',
  'udhaar diya',
  'udhar diya',
  'udhaar wapas',
  'baaki diya',
  'baki diya',
  'rupees diye',
  'diye',
  'diya',
  'chukaye',
  'chukaya',
  'उधार दिया',
  'उधार चुकाया',
  'बाकी दिया',
  'रुपये दिए',
  'दिए',
  'udhaar ichadu',
  'udhaar ichindi',
  'udhaar kattadu',
  'baki ichadu',
  'ichadu',
  'ichindi',
  'బాకీ ఇచ్చాడు',
  'ఇచ్చింది',
  'ఇచ్చాడు',
  'అప్పు తీర్చాడు',
];

const UDHAAR_ADD_KEYWORDS = [
  'udhaar add',
  'udhar add',
  'add udhaar',
  'add udhar',
  'add credit',
  'udhaar likho',
  'udhar likho',
  'udhaar mein likho',
  'khate mein likho',
  'khate me likho',
  'appu rayi',
  'appu add',
  'उधार जोड़ो',
  'उधार लिखो',
  'అప్పు రాయి',
];

const STOCK_ADJUST_KEYWORDS = [
  'to stock',
  'from stock',
  'in stock',
  'stock mein',
  'stock me',
  'update stock',
  'stock add',
  'add stock',
  'deduct stock',
  'remove stock',
  'damaged',
  'స్టాక్ పెంచు',
  'स्टॉक बढ़ाओ',
];

const PRODUCT_ADD_KEYWORDS = [
  'new product',
  'add product',
  'create product',
  'naya product',
  'product add',
  'కొత్త ప్రొడక్ట్',
  'नया प्रोडक्ट',
];

const PURCHASE_KEYWORDS = [
  'restock',
  'stock purchase',
  'purchased stock',
  'bought stock',
  'for stock',
  'wholesale',
  'from supplier',
  'from distributor',
  'from mart',
  'from traders',
  'supplier',
  'kharida stock',
  'maal aaya',
  'stock aaya',
  'కొన్నాను స్టాక్',
  'स्टॉक खरीदा',
];

const EXPENSE_INTENT_WORDS = [
  'expense',
  'expenses',
  'kharcha',
  'kharch',
  'खर्च',
  'ఖర్చు',
  'rent',
  'electricity',
  'current bill',
  'bijli',
  'transport',
  'auto charge',
  'petrol',
  'salary',
  'repair',
];

const SALE_KEYWORDS = [
  'bought',
  'buy',
  'sold',
  'sell',
  'sale',
  'took',
  'taken',
  'purchase',
  'kharida',
  'liya',
  'becha',
  'becho',
  'konnadu',
  'teeskunnadu',
  'ammu',
  'కొన్నాడు',
  'కొన్నారు',
  'అమ్ము',
  'खरीदा',
  'बेचा',
  'बेचो',
  'लिया',
];

function normalizeText(text: string): string {
  // Replace number words with digits for easier matching while keeping original text intact
  let normalized = text
    .replace(/₹/g, ' rupees ')
    .replace(/rs\.?/gi, ' rupees ')
    .replace(/rupaye|rupayalu|रुपये|रुपए|రూపాయలు/gi, ' rupees ');

  // Convert standalone number words
  const tokens = normalized.split(/(\s+|[,.!?])/);
  const converted = tokens.map((tok) => {
    const clean = tok.toLowerCase().trim();
    if (NUMBER_WORDS[clean] !== undefined) {
      return String(NUMBER_WORDS[clean]);
    }
    return tok;
  });
  normalized = converted.join('');
  return normalized;
}

function detectCustomer(text: string, customers: Customer[]): { id: string | null; name: string } {
  const lower = text.toLowerCase();
  for (const c of customers) {
    const pattern = new RegExp(`\\b${escapeRegex(c.name.toLowerCase())}\\b`, 'i');
    if (pattern.test(lower)) {
      return { id: c.id, name: c.name };
    }
  }

  // Try extracting capitalized name near start or after "customer" / "to" / "from"
  const explicitMatch = text.match(/(?:customer|to|from)\s+([A-Z][a-z]{2,20})/);
  if (explicitMatch) {
    const candidate = explicitMatch[1];
    const ignore = ['Cash', 'Paid', 'Bought', 'Sold', 'Rupees', 'Rice', 'Sugar', 'Milk', 'Tomorrow', 'Today'];
    if (!ignore.includes(candidate)) {
      return { id: null, name: candidate };
    }
  }

  const startName = text.match(/^\s*([A-Z][a-z]{2,18})\s+(?:bought|took|paid|gave|ne|garu|ko)\b/);
  if (startName) {
    return { id: null, name: startName[1] };
  }

  return { id: null, name: '' };
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchProductsInText(normalized: string, products: Product[]): ParsedSaleItemDraft[] {
  const lower = normalized.toLowerCase();
  const matched: ParsedSaleItemDraft[] = [];

  for (const prod of products) {
    const candidateTerms = [prod.name.toLowerCase(), ...prod.aliases.map((a) => a.toLowerCase())]
      .sort((a, b) => b.length - a.length);

    let foundTerm: string | null = null;
    for (const term of candidateTerms) {
      const re = new RegExp(`(?:^|\\s)${escapeRegex(term)}(?:s)?(?:\\s|,|\\.|$)`, 'i');
      if (re.test(lower)) {
        foundTerm = term;
        break;
      }
    }

    if (foundTerm) {
      // Look for a quantity right before the product term, e.g., "2 rice bags" or "3 kg sugar"
      const qtyBeforeRe = new RegExp(
        `(\\d+(?:\\.\\d+)?)\\s*(?:kg|kilo|g|gm|l|litre|liter|ml|pack|packs|packet|packets|bag|bags|pc|pcs|bar|bars|bottle|bottles)?\\s*${escapeRegex(foundTerm)}`,
        'i'
      );
      const qtyAfterRe = new RegExp(
        `${escapeRegex(foundTerm)}s?\\s*(?:x|\\*)?\\s*(\\d+(?:\\.\\d+)?)\\s*(?:kg|kilo|l|pack|packs|packet|packets|bag|bags|pc|pcs)?`,
        'i'
      );

      let quantity: number | null = null;
      const beforeMatch = lower.match(qtyBeforeRe);
      if (beforeMatch) {
        quantity = parseFloat(beforeMatch[1]);
      } else {
        const afterMatch = lower.match(qtyAfterRe);
        if (afterMatch) {
          quantity = parseFloat(afterMatch[1]);
        }
      }

      const unitPrice = prod.sellingPrice;
      const lineTotal = quantity !== null ? roundMoney(quantity * unitPrice) : null;

      matched.push({
        productId: prod.id,
        productName: prod.name,
        unit: prod.unit,
        quantity,
        unitPrice,
        lineTotal,
      });
    }
  }

  return matched;
}

function extractAmountPatterns(normalized: string): {
  totalAmount: number | null;
  cashPaid: number | null;
  udhaarAmount: number | null;
  paymentMethod: PaymentMethod;
} {
  const lower = normalized.toLowerCase();

  let totalAmount: number | null = null;
  let cashPaid: number | null = null;
  let udhaarAmount: number | null = null;

  // 1. Explicit total: "for 1200 rupees", "total 1200", "worth 1200", "of 1200 rupees"
  const totalMatch = lower.match(
    /(?:for|total|worth|amount|bill|cost)\s+(?:rs\.?|rupees)?\s*(\d+(?:\.\d+)?)\s*(?:rupees)?/i
  );
  if (totalMatch) {
    totalAmount = parseFloat(totalMatch[1]);
  }

  // 2. Explicit cash paid: "paid 700 cash", "paid 700", "700 cash", "gave 700", "upi 700"
  const cashPatterns = [
    /(?:paid|gave|cash|received|diya|ichadu|किया|दिया|ఇచ్చాడు)\s+(\d+(?:\.\d+)?)\s*(?:rupees)?\s*(?:cash|upi|by cash|in cash)?/i,
    /(\d+(?:\.\d+)?)\s*(?:rupees)?\s*(?:cash|in cash|by cash|upi|paid|diya|ichadu)/i,
  ];
  for (const pat of cashPatterns) {
    const m = lower.match(pat);
    if (m) {
      cashPaid = parseFloat(m[1]);
      break;
    }
  }

  // 3. Explicit udhaar / credit / tomorrow / balance: "pay 500 tomorrow", "500 udhaar", "500 credit", "balance 500", "500 baki"
  const udhaarPatterns = [
    /(?:pay|will pay|udhaar|udhar|credit|balance|remaining|baki|baaki|tomorrow|later)\s+(?:of\s+)?(\d+(?:\.\d+)?)\s*(?:rupees)?/i,
    /(\d+(?:\.\d+)?)\s*(?:rupees)?\s*(?:udhaar|udhar|credit|balance|baki|baaki|tomorrow|later|pending)/i,
  ];
  for (const pat of udhaarPatterns) {
    const m = lower.match(pat);
    if (m) {
      udhaarAmount = parseFloat(m[1]);
      break;
    }
  }

  // Fallback: if single standalone rupee number mentioned and totalAmount still null
  if (totalAmount === null) {
    const rupeeMatch = lower.match(/(\d+(?:\.\d+)?)\s*rupees/);
    if (rupeeMatch) {
      const val = parseFloat(rupeeMatch[1]);
      if (val !== cashPaid && val !== udhaarAmount) {
        totalAmount = val;
      } else if (cashPaid !== null && udhaarAmount === null) {
        totalAmount = val;
      }
    }
  }

  // Reconcile total, cash, udhaar carefully without inventing unknown figures
  const mentionsFullCredit =
    /\b(on credit|on udhaar|full udhaar|all udhaar|will pay later|will pay tomorrow|baki|baaki)\b/i.test(
      lower
    ) && cashPaid === null;
  const mentionsUpi = /\b(upi|gpay|phonepe|paytm|online)\b/i.test(lower);

  if (totalAmount === null && cashPaid !== null && udhaarAmount !== null) {
    totalAmount = roundMoney(cashPaid + udhaarAmount);
  }

  if (totalAmount !== null) {
    if (cashPaid !== null && udhaarAmount === null) {
      udhaarAmount = Math.max(0, roundMoney(totalAmount - cashPaid));
    } else if (udhaarAmount !== null && cashPaid === null) {
      cashPaid = Math.max(0, roundMoney(totalAmount - udhaarAmount));
    } else if (cashPaid === null && udhaarAmount === null) {
      if (mentionsFullCredit) {
        cashPaid = 0;
        udhaarAmount = totalAmount;
      } else {
        cashPaid = totalAmount;
        udhaarAmount = 0;
      }
    }
  }

  let paymentMethod: PaymentMethod = 'cash';
  if (cashPaid !== null && udhaarAmount !== null) {
    if (cashPaid === 0 && udhaarAmount > 0) paymentMethod = 'credit';
    else if (cashPaid > 0 && udhaarAmount > 0) paymentMethod = 'split';
    else if (mentionsUpi) paymentMethod = 'upi';
    else paymentMethod = 'cash';
  } else if (mentionsUpi) {
    paymentMethod = 'upi';
  }

  return { totalAmount, cashPaid, udhaarAmount, paymentMethod };
}

export function parseVoiceTransaction(
  transcript: string,
  language: VoiceLanguage,
  products: Product[],
  customers: Customer[]
): ParsedTransactionDraft {
  const cleanTranscript = transcript.trim();
  const normalized = normalizeText(cleanTranscript);
  const lower = normalized.toLowerCase();

  const customer = detectCustomer(cleanTranscript, customers);
  const items = matchProductsInText(normalized, products);
  const amounts = extractAmountPatterns(normalized);

  // Detect Intent
  let intent: ParsedIntentType = 'unknown';

  const isMemoryPhrase =
    /\b(remember|remind me|keep in mind|don'?t forget|note that|yaad rakhna|yaad rakho|gurthunchuko|gurthu pettuko|gurthupettuko)\b/i.test(
      cleanTranscript
    ) || /(याद\s*रखना|याद\s*रखो|గుర్తుంచుకో|గుర్తు\s*పెట్టుకో|గుర్తుపెట్టుకో)/.test(cleanTranscript);

  if (isMemoryPhrase) {
    return {
      draftId: makeId('draft'),
      intent: 'unknown',
      language,
      originalTranscript: cleanTranscript,
      customerId: null,
      customerName: '',
      supplierName: '',
      items: [],
      totalAmount: null,
      cashPaid: null,
      udhaarAmount: null,
      paymentMethod: 'cash',
      expenseCategory: 'Miscellaneous',
      notes: cleanTranscript,
      clarifications: [
        {
          field: 'intent',
          prompt: 'Memory command detected; handled by Voice Memory Store.',
        },
      ],
      confidenceNote: 'Memory phrase excluded from transaction parsing.',
    };
  }

  const hasProductAddTerm = PRODUCT_ADD_KEYWORDS.some((kw) => lower.includes(kw));
  const hasStockAdjustTerm = STOCK_ADJUST_KEYWORDS.some((kw) => lower.includes(kw));
  const hasUdhaarAddTerm = UDHAAR_ADD_KEYWORDS.some((kw) => lower.includes(kw));
  const hasRepaymentTerm = REPAYMENT_KEYWORDS.some((kw) => lower.includes(kw));
  const hasPurchaseTerm = PURCHASE_KEYWORDS.some((kw) => lower.includes(kw));
  const hasExpenseTerm = EXPENSE_INTENT_WORDS.some((kw) => lower.includes(kw));
  const hasSaleTerm = SALE_KEYWORDS.some((kw) => lower.includes(kw));

  if (hasProductAddTerm) {
    intent = 'product_add';
  } else if (hasStockAdjustTerm && items.length > 0) {
    intent = 'stock_adjust';
  } else if (hasUdhaarAddTerm && items.length === 0) {
    intent = 'udhaar_add';
  } else if (hasExpenseTerm && items.length === 0) {
    intent = 'expense';
  } else if (hasPurchaseTerm) {
    intent = 'purchase';
  } else if (hasSaleTerm || items.length > 0) {
    intent = 'sale';
  } else if (hasRepaymentTerm && items.length === 0) {
    intent = 'repayment';
  } else if (customer.name && (amounts.cashPaid || amounts.totalAmount)) {
    // e.g., "Ramesh paid 500 rupees" without products -> likely repayment
    intent = 'repayment';
  }

  // Detect expense category
  let expenseCategory: ExpenseCategory = 'Miscellaneous';
  for (const entry of EXPENSE_KEYWORDS) {
    if (entry.terms.some((t) => lower.includes(t))) {
      expenseCategory = entry.category;
      break;
    }
  }

  // Detect supplier for purchases
  let supplierName = '';
  const supplierMatch = cleanTranscript.match(
    /(?:from|supplier)\s+([A-Za-z0-9\s]{2,35}?)(?:\s+(?:for|at|worth|rupees|rs|,|\.)|$)/i
  );
  if (supplierMatch) {
    supplierName = supplierMatch[1].trim();
  }

  // Calculate total from items ONLY if quantities & prices are known and total was not explicitly stated
  let totalAmount = amounts.totalAmount;
  let cashPaid = amounts.cashPaid;
  let udhaarAmount = amounts.udhaarAmount;
  let paymentMethod = amounts.paymentMethod;

  if (intent === 'sale' && totalAmount === null && items.length > 0) {
    const allHaveLines = items.every((i) => i.lineTotal !== null);
    if (allHaveLines) {
      totalAmount = roundMoney(items.reduce((sum, i) => sum + (i.lineTotal || 0), 0));
      if (cashPaid === null && udhaarAmount === null) {
        const isCredit = /\b(credit|udhaar|udhar|tomorrow|later|baki)\b/i.test(lower);
        cashPaid = isCredit ? 0 : totalAmount;
        udhaarAmount = isCredit ? totalAmount : 0;
        paymentMethod = isCredit ? 'credit' : paymentMethod;
      } else if (cashPaid !== null && udhaarAmount === null) {
        udhaarAmount = Math.max(0, roundMoney(totalAmount - cashPaid));
        paymentMethod = udhaarAmount > 0 ? (cashPaid > 0 ? 'split' : 'credit') : paymentMethod;
      } else if (udhaarAmount !== null && cashPaid === null) {
        cashPaid = Math.max(0, roundMoney(totalAmount - udhaarAmount));
        paymentMethod = cashPaid > 0 && udhaarAmount > 0 ? 'split' : paymentMethod;
      }
    }
  }

  // If single item sale & totalAmount explicitly given, adjust unitPrice proportionally to match totalAmount
  if (intent === 'sale' && items.length === 1 && totalAmount !== null && items[0].quantity && items[0].quantity > 0) {
    const qty = items[0].quantity;
    items[0] = {
      ...items[0],
      unitPrice: roundMoney(totalAmount / qty),
      lineTotal: totalAmount,
    };
  }

  // For repayment, expense, or direct udhaar add, capture primary amount
  if ((intent === 'repayment' || intent === 'expense' || intent === 'udhaar_add') && totalAmount === null) {
    const anyNum = lower.match(/(\d+(?:\.\d+)?)/);
    if (anyNum) {
      totalAmount = parseFloat(anyNum[1]);
    } else if (cashPaid !== null) {
      totalAmount = cashPaid;
    }
  }
  if (intent === 'repayment' && totalAmount !== null) {
    cashPaid = totalAmount;
    udhaarAmount = 0;
  }
  if (intent === 'udhaar_add' && totalAmount !== null) {
    cashPaid = 0;
    udhaarAmount = totalAmount;
    paymentMethod = 'credit';
  }

  // Handle stock_adjust direction
  let stockDeltaDirection: 'add' | 'deduct' = 'add';
  if (intent === 'stock_adjust') {
    if (/\b(deduct|remove|minus|reduce|damaged|kam|less|ghatao|theesey)\b/i.test(lower)) {
      stockDeltaDirection = 'deduct';
    }
    if (totalAmount === null) totalAmount = 1;
  }

  // Handle product_add extraction
  let newProductName = '';
  let newProductUnit = 'kg';
  if (intent === 'product_add') {
    const prodNameMatch = cleanTranscript.match(
      /(?:new product|add product|create product|naya product)\s+([A-Za-z][A-Za-z\s]{1,25}?)(?:\s+(?:at|for|price|rupees|rs|per|\d)|$)/i
    );
    if (prodNameMatch) {
      newProductName = prodNameMatch[1].trim();
    }
    const unitMatch = lower.match(/\b(kg|bag|pack|packet|liter|litre|l|pc|pcs|bar|bottle)\b/i);
    if (unitMatch) {
      newProductUnit = unitMatch[1].toLowerCase();
    }
    if (totalAmount === null) {
      const priceNum = lower.match(/(\d+(?:\.\d+)?)/);
      if (priceNum) totalAmount = parseFloat(priceNum[1]);
    }
  }

  // Build Clarifications — NEVER invent missing amounts or products!
  const clarifications: ClarificationNeed[] = [];

  if (!cleanTranscript) {
    clarifications.push({
      field: 'intent',
      prompt: 'Speak or type a shop transaction to parse.',
    });
  } else {
    if (intent === 'unknown') {
      clarifications.push({
        field: 'intent',
        prompt: 'Is this a Sale, Udhaar Repayment, Stock Purchase, or Expense?',
      });
    }
    if ((intent === 'sale' || intent === 'purchase' || intent === 'stock_adjust') && items.length === 0) {
      clarifications.push({
        field: 'product',
        prompt: 'Which product was sold or updated? Please select or say the product name.',
      });
    }
    if ((intent === 'sale' || intent === 'purchase' || intent === 'stock_adjust') && items.some((i) => !i.quantity || i.quantity <= 0)) {
      clarifications.push({
        field: 'quantity',
        prompt: 'Please specify the quantity for each product.',
      });
    }
    if (intent === 'product_add' && !newProductName) {
      clarifications.push({
        field: 'product',
        prompt: 'What is the new product name?',
      });
    }
    if (intent !== 'stock_adjust' && (totalAmount === null || totalAmount <= 0)) {
      clarifications.push({
        field: 'totalAmount',
        prompt: 'Please say or enter the exact rupee amount before saving.',
      });
    }
    if (
      (intent === 'sale' && (udhaarAmount || 0) > 0 && !customer.name) ||
      ((intent === 'repayment' || intent === 'udhaar_add') && !customer.name)
    ) {
      clarifications.push({
        field: 'customer',
        prompt: 'Which customer is this for? Please say or select the customer name.',
      });
    }
  }

  let confidenceNote = 'Parsed locally using rule-based multilingual engine.';
  if (clarifications.length > 0) {
    confidenceNote = `${clarifications.length} clarification(s) needed before confirmation.`;
  } else if (intent === 'sale') {
    confidenceNote = 'Ready for confirmation: Sale, inventory deduction, udhaar & bill preview prepared.';
  }

  return {
    draftId: makeId('draft'),
    intent,
    language,
    originalTranscript: cleanTranscript,
    customerId: customer.id,
    customerName: customer.name || (intent === 'sale' && (udhaarAmount || 0) === 0 ? 'Walk-in Customer' : ''),
    supplierName: supplierName || 'Wholesale Supplier',
    items,
    totalAmount,
    cashPaid,
    udhaarAmount,
    paymentMethod,
    expenseCategory,
    notes: cleanTranscript,
    clarifications,
    confidenceNote,
    stockDeltaDirection,
    newProductName,
    newProductUnit,
  };
}
