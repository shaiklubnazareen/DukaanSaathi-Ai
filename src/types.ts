export type NavSection =
  | 'home'
  | 'voice'
  | 'sales'
  | 'bills'
  | 'udhaar'
  | 'inventory'
  | 'purchases'
  | 'expenses'
  | 'reports'
  | 'ask';

export type VoiceLanguage =
  | 'en-IN'
  | 'hi-IN'
  | 'te-IN'
  | 'ta-IN'
  | 'kn-IN'
  | 'ml-IN'
  | 'mr-IN'
  | 'bn-IN';

export type PaymentMethod = 'cash' | 'upi' | 'credit' | 'split';

export type ExpenseCategory =
  | 'Rent'
  | 'Electricity'
  | 'Transport'
  | 'Staff'
  | 'Maintenance'
  | 'Miscellaneous';

export interface Product {
  id: string;
  name: string;
  aliases: string[];
  unit: string;
  stock: number;
  purchasePrice: number;
  sellingPrice: number;
  lowStockThreshold: number;
  updatedAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  outstandingUdhaar: number;
  createdAt: string;
}

export interface SaleLineItem {
  productId: string;
  productName: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  purchaseCostPerUnit: number;
  lineTotal: number;
}

export interface SaleRecord {
  id: string;
  billId: string;
  invoiceNumber: string;
  date: string; // ISO timestamp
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
  confirmed: true;
}

export interface BillRecord {
  id: string;
  invoiceNumber: string;
  saleId: string;
  date: string;
  shopName: string;
  customerName: string;
  customerPhone?: string;
  items: SaleLineItem[];
  totalAmount: number;
  amountPaid: number;
  remainingCredit: number;
  paymentMethod: PaymentMethod;
}

export interface UdhaarRepayment {
  id: string;
  customerId: string;
  customerName: string;
  amount: number;
  paymentMethod: 'cash' | 'upi';
  date: string;
  notes?: string;
  source: 'voice' | 'manual';
  originalTranscript?: string;
  confirmed: true;
}

export interface PurchaseRecord {
  id: string;
  supplierName: string;
  productId: string;
  productName: string;
  unit: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
  date: string;
  notes?: string;
  source: 'voice' | 'manual';
  originalTranscript?: string;
  confirmed: true;
}

export interface ExpenseRecord {
  id: string;
  category: ExpenseCategory;
  amount: number;
  date: string;
  notes: string;
  source: 'voice' | 'manual';
  originalTranscript?: string;
  confirmed: true;
}

export interface StockAdjustment {
  id: string;
  productId: string;
  productName: string;
  delta: number;
  reason: string;
  date: string;
}

export type MemoryCategory =
  | 'shop_schedule'
  | 'supplier'
  | 'inventory_reminder'
  | 'customer_note'
  | 'general_reminder';

export interface ShopMemory {
  id: string;
  shopId: string;
  content: string;
  normalizedKeywords: string[];
  category: MemoryCategory;
  language: VoiceLanguage;
  createdAt: string;
  updatedAt: string;
}

export type VoiceTopIntent =
  | 'SAVE_MEMORY'
  | 'RETRIEVE_MEMORY'
  | 'UPDATE_MEMORY'
  | 'DELETE_MEMORY'
  | 'SALES'
  | 'EXPENSE'
  | 'STOCK_UPDATE'
  | 'UDHAR'
  | 'GENERAL_QUERY';

export interface ShopState {
  version: number;
  shopId: string;
  shopName: string;
  nextInvoiceSeq: number;
  products: Product[];
  customers: Customer[];
  sales: SaleRecord[];
  bills: BillRecord[];
  repayments: UdhaarRepayment[];
  purchases: PurchaseRecord[];
  expenses: ExpenseRecord[];
  stockAdjustments: StockAdjustment[];
  memories: ShopMemory[];
  processedTokens: string[];
}

export type ParsedIntentType =
  | 'sale'
  | 'repayment'
  | 'purchase'
  | 'expense'
  | 'udhaar_add'
  | 'stock_adjust'
  | 'product_add'
  | 'unknown';

export interface ParsedSaleItemDraft {
  productId: string | null;
  productName: string;
  unit: string;
  quantity: number | null;
  unitPrice: number | null;
  lineTotal: number | null;
}

export interface ClarificationNeed {
  field: 'intent' | 'product' | 'quantity' | 'totalAmount' | 'customer' | 'category' | 'supplier';
  prompt: string;
}

export interface ParsedTransactionDraft {
  draftId: string;
  intent: ParsedIntentType;
  language: VoiceLanguage;
  originalTranscript: string;
  customerId: string | null;
  customerName: string;
  supplierName: string;
  items: ParsedSaleItemDraft[];
  totalAmount: number | null;
  cashPaid: number | null;
  udhaarAmount: number | null;
  paymentMethod: PaymentMethod;
  expenseCategory: ExpenseCategory;
  notes: string;
  clarifications: ClarificationNeed[];
  confidenceNote: string;
  stockDeltaDirection?: 'add' | 'deduct';
  newProductName?: string;
  newProductUnit?: string;
}

export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  language: VoiceLanguage;
  timestamp: string;
  billId?: string;
  statusTag?: string;
}
