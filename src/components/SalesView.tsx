import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { PaymentMethod, SaleLineItem, SaleRecord, ShopState } from '../types';
import { commitConfirmedSale } from '../storage/shopStore';
import {
  formatDateTime,
  formatINR,
  isSameLocalDay,
  isSameLocalMonth,
  isWithinLastDays,
  makeId,
  roundMoney,
  toLocalDateInputValue,
} from '../utils/format';

interface SalesViewProps {
  state: ShopState;
  onStateUpdated: (nextState: ShopState, message: string) => void;
  onOpenBill: (billId: string) => void;
}

type DateFilterMode = 'all' | 'today' | 'week' | 'month' | 'custom';

export const SalesView: React.FC<SalesViewProps> = ({
  state,
  onStateUpdated,
  onOpenBill,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [dateMode, setDateMode] = useState<DateFilterMode>('all');
  const [customDate, setCustomDate] = useState(toLocalDateInputValue());
  const [selectedSale, setSelectedSale] = useState<SaleRecord | null>(null);

  // New Manual Sale Modal
  const [isNewSaleOpen, setIsNewSaleOpen] = useState(false);
  const [step, setStep] = useState<'form' | 'review'>('form');
  const [submissionToken, setSubmissionToken] = useState('');
  const [customerId, setCustomerId] = useState<string>('');
  const [newCustomerName, setNewCustomerName] = useState('');
  const [items, setItems] = useState<{ productId: string; quantity: number; unitPrice: number }[]>(
    []
  );
  const [cashPaidStr, setCashPaidStr] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState('');
  const [allowNegativeStock, setAllowNegativeStock] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const openNewSaleModal = () => {
    const first = state.products[0];
    setItems(
      first ? [{ productId: first.id, quantity: 1, unitPrice: first.sellingPrice }] : []
    );
    setCustomerId('');
    setNewCustomerName('');
    setCashPaidStr(first ? String(first.sellingPrice) : '0');
    setPaymentMethod('cash');
    setNotes('');
    setAllowNegativeStock(false);
    setFormError(null);
    setStep('form');
    setSubmissionToken(makeId('manual_sale'));
    setIsNewSaleOpen(true);
  };

  const computedTotal = useMemo(() => {
    return roundMoney(
      items.reduce((sum, it) => sum + (it.quantity || 0) * (it.unitPrice || 0), 0)
    );
  }, [items]);

  const cashPaid = useMemo(() => {
    const parsed = parseFloat(cashPaidStr);
    if (Number.isNaN(parsed)) return 0;
    return roundMoney(parsed);
  }, [cashPaidStr]);

  const udhaarAmount = useMemo(() => {
    return Math.max(0, roundMoney(computedTotal - cashPaid));
  }, [computedTotal, cashPaid]);

  const resolvedCustomerName = useMemo(() => {
    if (customerId) {
      return state.customers.find((c) => c.id === customerId)?.name || 'Customer';
    }
    return newCustomerName.trim() || 'Walk-in Customer';
  }, [customerId, newCustomerName, state.customers]);

  const stockWarnings = useMemo(() => {
    return items
      .map((it) => {
        const prod = state.products.find((p) => p.id === it.productId);
        if (!prod) return null;
        const next = roundMoney(prod.stock - it.quantity);
        if (next < 0) {
          return `${prod.name}: ${prod.stock} → ${next} ${prod.unit}`;
        }
        return null;
      })
      .filter((x): x is string => Boolean(x));
  }, [items, state.products]);

  const handleProceedToReview = () => {
    setFormError(null);
    if (items.length === 0) {
      setFormError('Add at least one product.');
      return;
    }
    for (const it of items) {
      if (!it.productId || it.quantity <= 0 || it.unitPrice < 0) {
        setFormError('Each item needs a valid product, quantity > 0, and non-negative price.');
        return;
      }
    }
    if (computedTotal <= 0) {
      setFormError('Sale total must be greater than ₹0.');
      return;
    }
    if (cashPaid < 0 || cashPaid > computedTotal) {
      setFormError('Cash paid must be between ₹0 and the sale total.');
      return;
    }
    if (udhaarAmount > 0 && resolvedCustomerName === 'Walk-in Customer') {
      setFormError('Please select or enter a customer name when recording Udhaar credit.');
      return;
    }
    setStep('review');
  };

  const handleConfirmManualSale = () => {
    setFormError(null);
    if (stockWarnings.length > 0 && !allowNegativeStock) {
      setFormError('Confirm the negative stock checkbox below to continue.');
      return;
    }

    const lineItems: SaleLineItem[] = items.map((it) => {
      const prod = state.products.find((p) => p.id === it.productId)!;
      return {
        productId: prod.id,
        productName: prod.name,
        unit: prod.unit,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        purchaseCostPerUnit: prod.purchasePrice,
        lineTotal: roundMoney(it.quantity * it.unitPrice),
      };
    });

    const method: PaymentMethod =
      udhaarAmount > 0 && cashPaid > 0
        ? 'split'
        : udhaarAmount > 0
          ? 'credit'
          : paymentMethod === 'upi'
            ? 'upi'
            : 'cash';

    const result = commitConfirmedSale(state, {
      submissionToken,
      customerId: customerId || null,
      customerName: resolvedCustomerName,
      items: lineItems,
      totalAmount: computedTotal,
      cashPaid,
      udhaarAmount,
      paymentMethod: method,
      source: 'manual',
      notes: notes.trim() || undefined,
      allowNegativeStock,
    });

    if (!result.ok) {
      setFormError(result.error || 'Could not save sale.');
      return;
    }

    setIsNewSaleOpen(false);
    onStateUpdated(
      result.state,
      `Saved Sale ${result.invoiceNumber}: ${formatINR(computedTotal)} (${resolvedCustomerName}).`
    );
  };

  const filteredSales = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.sales.filter((sale) => {
      if (dateMode === 'today' && !isSameLocalDay(sale.date)) return false;
      if (dateMode === 'week' && !isWithinLastDays(sale.date, 7)) return false;
      if (dateMode === 'month' && !isSameLocalMonth(sale.date)) return false;
      if (dateMode === 'custom') {
        const saleDay = toLocalDateInputValue(new Date(sale.date));
        if (saleDay !== customDate) return false;
      }

      if (!q) return true;
      const itemNames = sale.items.map((i) => i.productName.toLowerCase()).join(' ');
      return (
        sale.customerName.toLowerCase().includes(q) ||
        sale.invoiceNumber.toLowerCase().includes(q) ||
        itemNames.includes(q) ||
        (sale.originalTranscript || '').toLowerCase().includes(q)
      );
    });
  }, [state.sales, searchQuery, dateMode, customDate]);

  const filteredTotal = roundMoney(filteredSales.reduce((s, x) => s + x.totalAmount, 0));
  const filteredCash = roundMoney(filteredSales.reduce((s, x) => s + x.cashPaid, 0));
  const filteredUdhaar = roundMoney(filteredSales.reduce((s, x) => s + x.udhaarAmount, 0));

  return (
    <div className="space-y-5">
      {/* Top Action & Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900">Sales Register</h2>
            <p className="text-xs sm:text-sm text-slate-500">
              {filteredSales.length} sale(s) · Total {formatINR(filteredTotal)} · Cash{' '}
              {formatINR(filteredCash)} · Udhaar {formatINR(filteredUdhaar)}
            </p>
          </div>
          <button
            type="button"
            onClick={openNewSaleModal}
            className="min-h-[46px] px-5 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Record Sale</span>
          </button>
        </div>

        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by customer, product, invoice #..."
              className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-slate-300 text-sm focus:border-blue-800 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'today', label: 'Today' },
                { id: 'week', label: '7 Days' },
                { id: 'month', label: 'Month' },
                { id: 'custom', label: 'Date' },
              ] as { id: DateFilterMode; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDateMode(tab.id)}
                className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  dateMode === tab.id
                    ? 'bg-white text-blue-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {dateMode === 'custom' && (
            <input
              type="date"
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              className="min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
            />
          )}
        </div>
      </div>

      {/* Sales List */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {filteredSales.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <ShoppingBag className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-base font-semibold text-slate-800">No sales match this filter</div>
            <p className="text-sm text-slate-500">
              Try changing the date filter or record a new sale.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredSales.map((sale) => (
              <div
                key={sale.id}
                className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => setSelectedSale(sale)}
                  className="text-left flex-1 min-w-0"
                >
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-sm sm:text-base font-bold text-slate-900">
                      {sale.customerName}
                    </span>
                    <span className="text-xs text-slate-400">·</span>
                    <span className="text-xs font-mono-num text-slate-500">
                      {sale.invoiceNumber}
                    </span>
                    <span className="text-xs text-slate-400">·</span>
                    <span className="text-xs text-slate-500">{sale.paymentMethod.toUpperCase()}</span>
                  </div>
                  <div className="text-xs sm:text-sm text-slate-600 mt-1 truncate">
                    {sale.items.map((i) => `${i.quantity} ${i.unit} ${i.productName}`).join(', ')}
                  </div>
                  <div className="text-xs text-slate-400 mt-1">
                    {formatDateTime(sale.date)}
                    {sale.source === 'voice' ? ' · Voice Entry' : ''}
                  </div>
                </button>

                <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                  <div className="text-left sm:text-right">
                    <div className="text-base font-bold text-slate-900 font-mono-num">
                      {formatINR(sale.totalAmount)}
                    </div>
                    <div className="text-xs font-mono-num text-slate-500">
                      Cash {formatINR(sale.cashPaid)}
                      {sale.udhaarAmount > 0 && (
                        <span className="text-blue-900 font-semibold">
                          {' '}
                          · Udhaar {formatINR(sale.udhaarAmount)}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenBill(sale.billId)}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 hover:border-blue-800 text-xs font-semibold text-blue-900 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Bill</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Sale Details Drawer/Modal */}
      {selectedSale && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-6 max-h-[88vh] overflow-y-auto space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-mono-num text-slate-500">
                  {selectedSale.invoiceNumber} · {formatDateTime(selectedSale.date)}
                </div>
                <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                  Sale to {selectedSale.customerName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSale(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {selectedSale.originalTranscript && (
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs sm:text-sm text-blue-950">
                <div className="font-semibold mb-0.5">Original Voice Transcript</div>
                &ldquo;{selectedSale.originalTranscript}&rdquo;
              </div>
            )}

            <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
              {selectedSale.items.map((item, idx) => (
                <div key={idx} className="px-3.5 py-2.5 flex justify-between text-sm">
                  <span>
                    {item.quantity} {item.unit} × {item.productName} ({formatINR(item.unitPrice)})
                  </span>
                  <span className="font-bold font-mono-num">{formatINR(item.lineTotal)}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-center bg-slate-50 rounded-xl p-3">
              <div>
                <div className="text-xs text-slate-500">Total</div>
                <div className="font-bold font-mono-num text-slate-900">
                  {formatINR(selectedSale.totalAmount)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Paid</div>
                <div className="font-bold font-mono-num text-emerald-700">
                  {formatINR(selectedSale.cashPaid)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Udhaar</div>
                <div className="font-bold font-mono-num text-blue-900">
                  {formatINR(selectedSale.udhaarAmount)}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setSelectedSale(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const bid = selectedSale.billId;
                  setSelectedSale(null);
                  onOpenBill(bid);
                }}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-blue-900 text-white text-sm font-semibold flex items-center gap-2"
              >
                <FileText className="w-4 h-4" />
                <span>Open Printable Bill</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Manual Sale Modal (with mandatory Review step) */}
      {isNewSaleOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-6 max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {step === 'form' ? 'Record New Sale' : 'Confirm Sale Details'}
              </h3>
              <button
                type="button"
                onClick={() => setIsNewSaleOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {step === 'form' ? (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Customer
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={customerId}
                      onChange={(e) => setCustomerId(e.target.value)}
                      className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
                    >
                      <option value="">Walk-in / New Customer</option>
                      {state.customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} (Current Udhaar: {formatINR(c.outstandingUdhaar)})
                        </option>
                      ))}
                    </select>
                    {!customerId && (
                      <input
                        type="text"
                        value={newCustomerName}
                        onChange={(e) => setNewCustomerName(e.target.value)}
                        placeholder="Customer name (required for udhaar)"
                        className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                      />
                    )}
                  </div>
                </div>

                {/* Line items */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">Products</span>
                    <button
                      type="button"
                      onClick={() => {
                        const first = state.products[0];
                        if (!first) return;
                        setItems((prev) => [
                          ...prev,
                          { productId: first.id, quantity: 1, unitPrice: first.sellingPrice },
                        ]);
                      }}
                      className="text-xs font-semibold text-blue-900 hover:underline"
                    >
                      + Add Product
                    </button>
                  </div>

                  {items.map((item, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <select
                        value={item.productId}
                        onChange={(e) => {
                          const prod = state.products.find((p) => p.id === e.target.value);
                          if (!prod) return;
                          setItems((prev) => {
                            const next = [...prev];
                            next[idx] = {
                              ...next[idx],
                              productId: prod.id,
                              unitPrice: prod.sellingPrice,
                            };
                            const nextTotal = roundMoney(
                              next.reduce((s, x) => s + x.quantity * x.unitPrice, 0)
                            );
                            setCashPaidStr(String(nextTotal));
                            return next;
                          });
                        }}
                        className="col-span-5 min-h-[44px] rounded-xl border border-slate-300 px-2.5 text-sm bg-white"
                      >
                        {state.products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.stock} {p.unit})
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="0.5"
                        step="0.5"
                        value={item.quantity}
                        onChange={(e) => {
                          const q = parseFloat(e.target.value) || 0;
                          setItems((prev) => {
                            const next = [...prev];
                            next[idx] = { ...next[idx], quantity: q };
                            const nextTotal = roundMoney(
                              next.reduce((s, x) => s + x.quantity * x.unitPrice, 0)
                            );
                            setCashPaidStr(String(nextTotal));
                            return next;
                          });
                        }}
                        placeholder="Qty"
                        className="col-span-3 min-h-[44px] rounded-xl border border-slate-300 px-2.5 text-sm font-mono-num"
                      />
                      <input
                        type="number"
                        min="0"
                        value={item.unitPrice}
                        onChange={(e) => {
                          const p = parseFloat(e.target.value) || 0;
                          setItems((prev) => {
                            const next = [...prev];
                            next[idx] = { ...next[idx], unitPrice: p };
                            const nextTotal = roundMoney(
                              next.reduce((s, x) => s + x.quantity * x.unitPrice, 0)
                            );
                            setCashPaidStr(String(nextTotal));
                            return next;
                          });
                        }}
                        placeholder="₹/unit"
                        className="col-span-3 min-h-[44px] rounded-xl border border-slate-300 px-2.5 text-sm font-mono-num"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setItems((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="Remove item"
                        className="col-span-1 min-h-[44px] flex items-center justify-center text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Payment breakdown */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-2xl p-3.5">
                  <div>
                    <div className="text-xs text-slate-500">Calculated Total</div>
                    <div className="text-xl font-bold text-slate-900 font-mono-num mt-1">
                      {formatINR(computedTotal)}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Amount Paid Now (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={cashPaidStr}
                      onChange={(e) => setCashPaidStr(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-mono-num"
                    />
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Remaining Udhaar</div>
                    <div className="text-xl font-bold text-blue-900 font-mono-num mt-1">
                      {formatINR(udhaarAmount)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Payment Mode
                    </label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="cash">Cash</option>
                      <option value="upi">UPI</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Notes (Optional)
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Any delivery or credit note..."
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                    />
                  </div>
                </div>

                {formError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
                    {formError}
                  </div>
                )}

                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setIsNewSaleOpen(false)}
                    className="min-h-[46px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleProceedToReview}
                    className="min-h-[46px] px-5 py-2 rounded-xl bg-blue-900 text-white text-sm font-semibold"
                  >
                    Review Sale
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Customer</span>
                    <span className="font-bold text-slate-900">{resolvedCustomerName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Total Sale</span>
                    <span className="font-bold font-mono-num text-slate-900">
                      {formatINR(computedTotal)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Paid Now</span>
                    <span className="font-bold font-mono-num text-emerald-700">
                      {formatINR(cashPaid)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Udhaar Added</span>
                    <span className="font-bold font-mono-num text-blue-900">
                      {formatINR(udhaarAmount)}
                    </span>
                  </div>
                </div>

                {stockWarnings.length > 0 && (
                  <label className="flex items-start gap-3 p-3.5 rounded-xl bg-red-50 border border-red-200 cursor-pointer text-sm text-red-900">
                    <input
                      type="checkbox"
                      checked={allowNegativeStock}
                      onChange={(e) => setAllowNegativeStock(e.target.checked)}
                      className="mt-1 w-4 h-4 accent-red-700"
                    />
                    <span>
                      <strong>Negative Stock Warning:</strong> {stockWarnings.join(', ')}. Confirm
                      to allow negative stock.
                    </span>
                  </label>
                )}

                {formError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
                    {formError}
                  </div>
                )}

                <div className="flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setStep('form')}
                    className="min-h-[46px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                  >
                    Back to Edit
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmManualSale}
                    className="min-h-[46px] px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Confirm &amp; Generate Bill</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
