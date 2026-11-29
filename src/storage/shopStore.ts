import { createDemoState } from '../data/demoData';
import {
  BillRecord,
  Customer,
  ExpenseCategory,
  ExpenseRecord,
  MemoryCategory,
  PaymentMethod,
  Product,
  PurchaseRecord,
  SaleLineItem,
  SaleRecord,
  ShopMemory,
  ShopState,
  UdhaarRepayment,
  VoiceLanguage,
} from '../types';
import { makeId, roundMoney } from '../utils/format';

const STORAGE_KEY = 'dukaansaathi_shop_state_v1';
const IDB_NAME = 'DukaanSaathiDB';
const IDB_STORE = 'shopState';
const IDB_KEY = 'primary';

function saveToIndexedDB(state: ShopState): void {
  try {
    if (typeof indexedDB === 'undefined') return;
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(state, IDB_KEY);
      } catch {
        // Ignore IDB write failures if localStorage succeeded
      }
    };
  } catch {
    // Graceful fallback to localStorage
  }
}

export function loadShopState(): ShopState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ShopState;
      if (parsed && Array.isArray(parsed.products) && Array.isArray(parsed.sales)) {
        return {
          ...parsed,
          shopId: parsed.shopId || 'dukaansaathi_demo_store',
          memories: Array.isArray(parsed.memories) ? parsed.memories : [],
          stockAdjustments: Array.isArray(parsed.stockAdjustments) ? parsed.stockAdjustments : [],
          processedTokens: Array.isArray(parsed.processedTokens) ? parsed.processedTokens : [],
        };
      }
    }
  } catch {
    // Corrupt storage fallback
  }
  const demo = createDemoState();
  saveShopState(demo);
  return demo;
}

export function saveShopState(state: ShopState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage quota exceeded or unavailable
  }
  saveToIndexedDB(state);
}

export function hydrateShopStateFromIndexedDB(): Promise<ShopState | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => {
        try {
          const db = req.result;
          const tx = db.transaction(IDB_STORE, 'readonly');
          const getReq = tx.objectStore(IDB_STORE).get(IDB_KEY);
          getReq.onsuccess = () => {
            const val = getReq.result as ShopState | undefined;
            if (val && Array.isArray(val.products) && Array.isArray(val.sales)) {
              resolve({
                ...val,
                shopId: val.shopId || 'dukaansaathi_demo_store',
                memories: Array.isArray(val.memories) ? val.memories : [],
                stockAdjustments: Array.isArray(val.stockAdjustments) ? val.stockAdjustments : [],
                processedTokens: Array.isArray(val.processedTokens) ? val.processedTokens : [],
              });
            } else {
              resolve(null);
            }
          };
          getReq.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function resetShopStateToDemo(): ShopState {
  const demo = createDemoState();
  saveShopState(demo);
  return demo;
}

export function formatInvoiceNumber(seq: number): string {
  const year = new Date().getFullYear();
  return `INV-${year}-${String(seq).padStart(4, '0')}`;
}

export interface ConfirmSaleInput {
  submissionToken: string;
  customerId: string | null;
  customerName: string;
  items: SaleLineItem[];
  totalAmount: number;
  cashPaid: number;
  udhaarAmount: number;
  paymentMethod: PaymentMethod;
  source: 'voice' | 'manual';
  originalTranscript?: string;
  parsedSummary?: string;
  notes?: string;
  allowNegativeStock?: boolean;
}

export interface MutationResult {
  ok: boolean;
  error?: string;
  state: ShopState;
  createdId?: string;
  invoiceNumber?: string;
}

export function commitConfirmedSale(state: ShopState, input: ConfirmSaleInput): MutationResult {
  if (state.processedTokens.includes(input.submissionToken)) {
    return {
      ok: false,
      error: 'Duplicate submission prevented. This sale was already saved.',
      state,
    };
  }

  if (!input.items.length) {
    return { ok: false, error: 'At least one product item is required.', state };
  }

  for (const item of input.items) {
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
      return { ok: false, error: `Invalid quantity for ${item.productName}.`, state };
    }
    if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
      return { ok: false, error: `Invalid price for ${item.productName}.`, state };
    }
  }

  const totalAmount = roundMoney(input.totalAmount);
  const cashPaid = roundMoney(input.cashPaid);
  const udhaarAmount = roundMoney(input.udhaarAmount);

  if (totalAmount <= 0) {
    return { ok: false, error: 'Sale total must be greater than ₹0.', state };
  }
  if (cashPaid < 0 || udhaarAmount < 0) {
    return { ok: false, error: 'Cash paid and udhaar cannot be negative.', state };
  }
  if (Math.abs(cashPaid + udhaarAmount - totalAmount) > 0.5) {
    return {
      ok: false,
      error: `Cash paid (₹${cashPaid}) + Udhaar (₹${udhaarAmount}) must equal Sale total (₹${totalAmount}).`,
      state,
    };
  }

  if (udhaarAmount > 0 && (!input.customerName.trim() || input.customerName.trim() === 'Walk-in Customer')) {
    return {
      ok: false,
      error: 'Please select or enter a customer name when recording Udhaar credit.',
      state,
    };
  }

  // Check inventory levels
  for (const item of input.items) {
    const prod = state.products.find((p) => p.id === item.productId);
    if (prod && prod.stock - item.quantity < 0 && !input.allowNegativeStock) {
      return {
        ok: false,
        error: `Not enough stock for ${prod.name} (Available: ${prod.stock} ${prod.unit}, Requested: ${item.quantity} ${prod.unit}). Confirm negative stock override to proceed.`,
        state,
      };
    }
  }

  const now = new Date().toISOString();
  const invoiceNumber = formatInvoiceNumber(state.nextInvoiceSeq);
  const saleId = makeId('sale');
  const billId = makeId('bill');

  // Resolve or create customer if needed
  let resolvedCustomerId = input.customerId;
  const trimmedCustomer = input.customerName.trim() || 'Walk-in Customer';
  let nextCustomers = [...state.customers];

  if (udhaarAmount > 0 || (trimmedCustomer !== 'Walk-in Customer' && !resolvedCustomerId)) {
    const existing = nextCustomers.find(
      (c) =>
        c.id === resolvedCustomerId ||
        c.name.toLowerCase() === trimmedCustomer.toLowerCase()
    );
    if (existing) {
      resolvedCustomerId = existing.id;
      nextCustomers = nextCustomers.map((c) =>
        c.id === existing.id
          ? { ...c, outstandingUdhaar: roundMoney(c.outstandingUdhaar + udhaarAmount) }
          : c
      );
    } else if (trimmedCustomer !== 'Walk-in Customer') {
      const newCust: Customer = {
        id: makeId('cust'),
        name: trimmedCustomer,
        phone: '',
        outstandingUdhaar: udhaarAmount,
        createdAt: now,
      };
      resolvedCustomerId = newCust.id;
      nextCustomers = [newCust, ...nextCustomers];
    }
  }

  // Deduct inventory atomically
  const nextProducts = state.products.map((prod) => {
    const qtyUsed = input.items
      .filter((it) => it.productId === prod.id)
      .reduce((sum, it) => sum + it.quantity, 0);
    if (qtyUsed === 0) return prod;
    return {
      ...prod,
      stock: roundMoney(prod.stock - qtyUsed),
      updatedAt: now,
    };
  });

  const customerObj = nextCustomers.find((c) => c.id === resolvedCustomerId);

  const saleRecord: SaleRecord = {
    id: saleId,
    billId,
    invoiceNumber,
    date: now,
    customerId: resolvedCustomerId,
    customerName: customerObj?.name ?? trimmedCustomer,
    items: input.items,
    totalAmount,
    cashPaid,
    udhaarAmount,
    paymentMethod: input.paymentMethod,
    source: input.source,
    originalTranscript: input.originalTranscript,
    parsedSummary: input.parsedSummary,
    notes: input.notes,
    confirmed: true,
  };

  const billRecord: BillRecord = {
    id: billId,
    invoiceNumber,
    saleId,
    date: now,
    shopName: state.shopName,
    customerName: saleRecord.customerName,
    customerPhone: customerObj?.phone || undefined,
    items: input.items,
    totalAmount,
    amountPaid: cashPaid,
    remainingCredit: udhaarAmount,
    paymentMethod: input.paymentMethod,
  };

  const nextState: ShopState = {
    ...state,
    nextInvoiceSeq: state.nextInvoiceSeq + 1,
    products: nextProducts,
    customers: nextCustomers,
    sales: [saleRecord, ...state.sales],
    bills: [billRecord, ...state.bills],
    processedTokens: [...state.processedTokens.slice(-50), input.submissionToken],
  };

  saveShopState(nextState);
  return { ok: true, state: nextState, createdId: saleId, invoiceNumber };
}

export interface ConfirmRepaymentInput {
  submissionToken: string;
  customerId: string;
  amount: number;
  paymentMethod: 'cash' | 'upi';
  notes?: string;
  source: 'voice' | 'manual';
  originalTranscript?: string;
}

export function commitConfirmedRepayment(
  state: ShopState,
  input: ConfirmRepaymentInput
): MutationResult {
  if (state.processedTokens.includes(input.submissionToken)) {
    return {
      ok: false,
      error: 'Duplicate submission prevented. This repayment was already saved.',
      state,
    };
  }

  const amount = roundMoney(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'Repayment amount must be greater than ₹0.', state };
  }

  const customer = state.customers.find((c) => c.id === input.customerId);
  if (!customer) {
    return { ok: false, error: 'Selected customer not found.', state };
  }

  const now = new Date().toISOString();
  const repaymentId = makeId('repay');
  const newBalance = Math.max(0, roundMoney(customer.outstandingUdhaar - amount));

  const repayment: UdhaarRepayment = {
    id: repaymentId,
    customerId: customer.id,
    customerName: customer.name,
    amount,
    paymentMethod: input.paymentMethod,
    date: now,
    notes: input.notes?.trim() || undefined,
    source: input.source,
    originalTranscript: input.originalTranscript,
    confirmed: true,
  };

  const nextState: ShopState = {
    ...state,
    customers: state.customers.map((c) =>
      c.id === customer.id ? { ...c, outstandingUdhaar: newBalance } : c
    ),
    repayments: [repayment, ...state.repayments],
    processedTokens: [...state.processedTokens.slice(-50), input.submissionToken],
  };

  saveShopState(nextState);
  return { ok: true, state: nextState, createdId: repaymentId };
}

export interface ConfirmPurchaseInput {
  submissionToken: string;
  supplierName: string;
  productId: string;
  quantity: number;
  totalCost: number;
  date?: string;
  notes?: string;
  source: 'voice' | 'manual';
  originalTranscript?: string;
}

export function commitConfirmedPurchase(
  state: ShopState,
  input: ConfirmPurchaseInput
): MutationResult {
  if (state.processedTokens.includes(input.submissionToken)) {
    return {
      ok: false,
      error: 'Duplicate submission prevented. This purchase was already saved.',
      state,
    };
  }

  const product = state.products.find((p) => p.id === input.productId);
  if (!product) {
    return { ok: false, error: 'Selected product not found.', state };
  }
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
    return { ok: false, error: 'Purchase quantity must be greater than 0.', state };
  }
  if (!Number.isFinite(input.totalCost) || input.totalCost <= 0) {
    return { ok: false, error: 'Purchase cost must be greater than ₹0.', state };
  }

  const supplier = input.supplierName.trim() || 'Wholesale Supplier';
  const totalCost = roundMoney(input.totalCost);
  const unitCost = roundMoney(totalCost / input.quantity);
  const now = input.date || new Date().toISOString();
  const purchaseId = makeId('purch');

  const purchase: PurchaseRecord = {
    id: purchaseId,
    supplierName: supplier,
    productId: product.id,
    productName: product.name,
    unit: product.unit,
    quantity: input.quantity,
    unitCost,
    totalCost,
    date: now,
    notes: input.notes?.trim() || undefined,
    source: input.source,
    originalTranscript: input.originalTranscript,
    confirmed: true,
  };

  const nextState: ShopState = {
    ...state,
    products: state.products.map((p) =>
      p.id === product.id
        ? {
            ...p,
            stock: roundMoney(p.stock + input.quantity),
            purchasePrice: unitCost,
            updatedAt: new Date().toISOString(),
          }
        : p
    ),
    purchases: [purchase, ...state.purchases],
    processedTokens: [...state.processedTokens.slice(-50), input.submissionToken],
  };

  saveShopState(nextState);
  return { ok: true, state: nextState, createdId: purchaseId };
}

export interface ConfirmExpenseInput {
  submissionToken: string;
  category: ExpenseCategory;
  amount: number;
  date?: string;
  notes: string;
  source: 'voice' | 'manual';
  originalTranscript?: string;
}

export function commitConfirmedExpense(
  state: ShopState,
  input: ConfirmExpenseInput
): MutationResult {
  if (state.processedTokens.includes(input.submissionToken)) {
    return {
      ok: false,
      error: 'Duplicate submission prevented. This expense was already saved.',
      state,
    };
  }
  const amount = roundMoney(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'Expense amount must be greater than ₹0.', state };
  }

  const expenseId = makeId('exp');
  const expense: ExpenseRecord = {
    id: expenseId,
    category: input.category,
    amount,
    date: input.date || new Date().toISOString(),
    notes: input.notes.trim() || `${input.category} expense`,
    source: input.source,
    originalTranscript: input.originalTranscript,
    confirmed: true,
  };

  const nextState: ShopState = {
    ...state,
    expenses: [expense, ...state.expenses],
    processedTokens: [...state.processedTokens.slice(-50), input.submissionToken],
  };

  saveShopState(nextState);
  return { ok: true, state: nextState, createdId: expenseId };
}

export function adjustProductStock(
  state: ShopState,
  productId: string,
  delta: number,
  reason: string,
  allowNegative = false
): MutationResult {
  const product = state.products.find((p) => p.id === productId);
  if (!product) {
    return { ok: false, error: 'Product not found.', state };
  }
  if (!Number.isFinite(delta) || delta === 0) {
    return { ok: false, error: 'Adjustment quantity cannot be zero.', state };
  }
  const nextStock = roundMoney(product.stock + delta);
  if (nextStock < 0 && !allowNegative) {
    return {
      ok: false,
      error: `Stock for ${product.name} would become negative (${nextStock} ${product.unit}). Please confirm if you want to allow negative stock.`,
      state,
    };
  }
  const now = new Date().toISOString();
  const nextState: ShopState = {
    ...state,
    products: state.products.map((p) =>
      p.id === productId ? { ...p, stock: nextStock, updatedAt: now } : p
    ),
    stockAdjustments: [
      {
        id: makeId('adj'),
        productId: product.id,
        productName: product.name,
        delta,
        reason: reason.trim() || (delta > 0 ? 'Stock added' : 'Stock deducted'),
        date: now,
      },
      ...state.stockAdjustments,
    ],
  };
  saveShopState(nextState);
  return { ok: true, state: nextState };
}

export function upsertProduct(
  state: ShopState,
  productInput: Omit<Product, 'id' | 'updatedAt'> & { id?: string }
): MutationResult {
  if (!productInput.name.trim()) {
    return { ok: false, error: 'Product name is required.', state };
  }
  if (productInput.sellingPrice < 0 || productInput.purchasePrice < 0) {
    return { ok: false, error: 'Prices cannot be negative.', state };
  }
  const now = new Date().toISOString();
  let nextProducts: Product[];
  let id = productInput.id;

  if (id) {
    nextProducts = state.products.map((p) =>
      p.id === id
        ? {
            ...p,
            ...productInput,
            name: productInput.name.trim(),
            updatedAt: now,
          }
        : p
    );
  } else {
    id = makeId('prod');
    const created: Product = {
      id,
      name: productInput.name.trim(),
      aliases: productInput.aliases.length
        ? productInput.aliases
        : [productInput.name.trim().toLowerCase()],
      unit: productInput.unit.trim() || 'pc',
      stock: roundMoney(productInput.stock),
      purchasePrice: roundMoney(productInput.purchasePrice),
      sellingPrice: roundMoney(productInput.sellingPrice),
      lowStockThreshold: Math.max(0, productInput.lowStockThreshold),
      updatedAt: now,
    };
    nextProducts = [created, ...state.products];
  }

  const nextState: ShopState = { ...state, products: nextProducts };
  saveShopState(nextState);
  return { ok: true, state: nextState, createdId: id };
}

export function addCustomer(state: ShopState, name: string, phone: string): MutationResult {
  const cleanName = name.trim();
  if (!cleanName) {
    return { ok: false, error: 'Customer name is required.', state };
  }
  const duplicate = state.customers.find(
    (c) => c.name.toLowerCase() === cleanName.toLowerCase()
  );
  if (duplicate) {
    return { ok: false, error: `Customer "${duplicate.name}" already exists.`, state };
  }
  const customer: Customer = {
    id: makeId('cust'),
    name: cleanName,
    phone: phone.trim(),
    outstandingUdhaar: 0,
    createdAt: new Date().toISOString(),
  };
  const nextState: ShopState = {
    ...state,
    customers: [customer, ...state.customers],
  };
  saveShopState(nextState);
  return { ok: true, state: nextState, createdId: customer.id };
}

export interface SaveMemoryInput {
  content: string;
  normalizedKeywords: string[];
  category: MemoryCategory;
  language: VoiceLanguage;
  submissionToken?: string;
}

export function saveShopMemory(state: ShopState, input: SaveMemoryInput): MutationResult {
  const cleanContent = input.content.trim();
  if (!cleanContent) {
    return { ok: false, error: 'Memory content cannot be empty.', state };
  }

  if (input.submissionToken && state.processedTokens.includes(input.submissionToken)) {
    return { ok: false, error: 'Duplicate memory save prevented.', state };
  }

  const now = new Date().toISOString();
  const existingMemories = Array.isArray(state.memories) ? state.memories : [];

  // Deduplicate identical memory content cleanly by refreshing timestamp
  const exactExisting = existingMemories.find(
    (m) => m.content.toLowerCase() === cleanContent.toLowerCase()
  );
  if (exactExisting) {
    const updated: ShopMemory = {
      ...exactExisting,
      normalizedKeywords: Array.from(
        new Set([...exactExisting.normalizedKeywords, ...input.normalizedKeywords])
      ),
      updatedAt: now,
    };
    const nextState: ShopState = {
      ...state,
      memories: [updated, ...existingMemories.filter((m) => m.id !== exactExisting.id)],
      processedTokens: input.submissionToken
        ? [...state.processedTokens.slice(-50), input.submissionToken]
        : state.processedTokens,
    };
    saveShopState(nextState);
    return { ok: true, state: nextState, createdId: updated.id };
  }

  const memory: ShopMemory = {
    id: makeId('mem'),
    shopId: state.shopId || 'dukaansaathi_demo_store',
    content: cleanContent,
    normalizedKeywords: Array.from(new Set(input.normalizedKeywords)),
    category: input.category,
    language: input.language,
    createdAt: now,
    updatedAt: now,
  };

  const nextState: ShopState = {
    ...state,
    memories: [memory, ...existingMemories],
    processedTokens: input.submissionToken
      ? [...state.processedTokens.slice(-50), input.submissionToken]
      : state.processedTokens,
  };
  saveShopState(nextState);
  return { ok: true, state: nextState, createdId: memory.id };
}

export interface UpdateMemoryInput {
  id: string;
  content: string;
  normalizedKeywords: string[];
  category?: MemoryCategory;
  language?: VoiceLanguage;
}

export function updateShopMemory(state: ShopState, input: UpdateMemoryInput): MutationResult {
  const existingMemories = Array.isArray(state.memories) ? state.memories : [];
  const target = existingMemories.find((m) => m.id === input.id);
  if (!target) {
    return { ok: false, error: 'Memory not found.', state };
  }
  const cleanContent = input.content.trim();
  if (!cleanContent) {
    return { ok: false, error: 'Updated memory content cannot be empty.', state };
  }

  const now = new Date().toISOString();
  const nextMemories = existingMemories.map((m) =>
    m.id === input.id
      ? {
          ...m,
          content: cleanContent,
          normalizedKeywords: Array.from(new Set(input.normalizedKeywords)),
          category: input.category || m.category,
          language: input.language || m.language,
          updatedAt: now,
        }
      : m
  );

  const nextState: ShopState = { ...state, memories: nextMemories };
  saveShopState(nextState);
  return { ok: true, state: nextState, createdId: input.id };
}

export function deleteShopMemory(state: ShopState, memoryId: string): MutationResult {
  const existingMemories = Array.isArray(state.memories) ? state.memories : [];
  if (!existingMemories.some((m) => m.id === memoryId)) {
    return { ok: false, error: 'Memory not found.', state };
  }
  const nextState: ShopState = {
    ...state,
    memories: existingMemories.filter((m) => m.id !== memoryId),
  };
  saveShopState(nextState);
  return { ok: true, state: nextState, createdId: memoryId };
}

export function clearAllShopMemories(state: ShopState): MutationResult {
  const existingMemories = Array.isArray(state.memories) ? state.memories : [];
  if (existingMemories.length === 0) {
    return { ok: false, error: 'No saved memories to clear.', state };
  }
  const nextState: ShopState = {
    ...state,
    memories: [],
  };
  saveShopState(nextState);
  return { ok: true, state: nextState };
}
