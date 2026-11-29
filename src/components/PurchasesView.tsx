import React, { useState } from 'react';
import { CheckCircle2, Plus, Truck, X } from 'lucide-react';
import { ShopState } from '../types';
import { commitConfirmedPurchase } from '../storage/shopStore';
import {
  formatDateTime,
  formatINR,
  makeId,
  roundMoney,
  toLocalDateInputValue,
} from '../utils/format';

interface PurchasesViewProps {
  state: ShopState;
  onStateUpdated: (nextState: ShopState, message: string) => void;
}

export const PurchasesView: React.FC<PurchasesViewProps> = ({ state, onStateUpdated }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [step, setStep] = useState<'form' | 'confirm'>('form');
  const [token, setToken] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [productId, setProductId] = useState(state.products[0]?.id || '');
  const [quantityStr, setQuantityStr] = useState('10');
  const [totalCostStr, setTotalCostStr] = useState('');
  const [dateStr, setDateStr] = useState(toLocalDateInputValue());
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const openModal = () => {
    const first = state.products[0];
    setToken(makeId('purch'));
    setSupplierName('');
    setProductId(first?.id || '');
    setQuantityStr('10');
    setTotalCostStr(first ? String(roundMoney(first.purchasePrice * 10)) : '');
    setDateStr(toLocalDateInputValue());
    setNotes('');
    setError(null);
    setStep('form');
    setModalOpen(true);
  };

  const selectedProduct = state.products.find((p) => p.id === productId);
  const qty = parseFloat(quantityStr) || 0;
  const totalCost = parseFloat(totalCostStr) || 0;

  const handleProceed = () => {
    setError(null);
    if (!selectedProduct) {
      setError('Select a product.');
      return;
    }
    if (qty <= 0) {
      setError('Quantity must be greater than 0.');
      return;
    }
    if (totalCost <= 0) {
      setError('Total purchase cost must be greater than ₹0.');
      return;
    }
    setStep('confirm');
  };

  const handleConfirm = () => {
    if (!selectedProduct) return;
    const isoDate = dateStr ? new Date(`${dateStr}T12:00:00`).toISOString() : undefined;
    const res = commitConfirmedPurchase(state, {
      submissionToken: token,
      supplierName: supplierName.trim() || 'Wholesale Supplier',
      productId: selectedProduct.id,
      quantity: qty,
      totalCost,
      date: isoDate,
      notes,
      source: 'manual',
    });
    if (!res.ok) {
      setError(res.error || 'Could not record purchase.');
      return;
    }
    setModalOpen(false);
    onStateUpdated(
      res.state,
      `Purchase confirmed: +${qty} ${selectedProduct.unit} ${selectedProduct.name} added to inventory.`
    );
  };

  const totalPurchaseSpend = roundMoney(
    state.purchases.reduce((sum, p) => sum + p.totalCost, 0)
  );

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900">Stock Purchases</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            {state.purchases.length} confirmed restock(s) · Total Spend{' '}
            <span className="font-mono-num font-semibold text-slate-800">
              {formatINR(totalPurchaseSpend)}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={openModal}
          className="min-h-[46px] px-5 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Record Purchase</span>
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {state.purchases.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Truck className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-base font-semibold text-slate-800">No purchases recorded yet</div>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {state.purchases.map((p) => (
              <div
                key={p.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-sm sm:text-base font-bold text-slate-900">
                    +{p.quantity} {p.unit} {p.productName}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Supplier: {p.supplierName} · {formatDateTime(p.date)}
                    {p.notes ? ` · ${p.notes}` : ''}
                  </div>
                </div>
                <div className="text-left sm:text-right shrink-0 font-mono-num">
                  <div className="text-base font-bold text-slate-900">
                    {formatINR(p.totalCost)}
                  </div>
                  <div className="text-xs text-slate-500">
                    {formatINR(p.unitCost)} / {p.unit}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Purchase Modal with Review Confirmation */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {step === 'form' ? 'Record Stock Purchase' : 'Confirm Stock Increase'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {step === 'form' ? (
              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Supplier Name
                  </label>
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="e.g. Sri Balaji Wholesale"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Product
                  </label>
                  <select
                    value={productId}
                    onChange={(e) => {
                      const pid = e.target.value;
                      setProductId(pid);
                      const prod = state.products.find((p) => p.id === pid);
                      if (prod) {
                        setTotalCostStr(String(roundMoney(prod.purchasePrice * qty)));
                      }
                    }}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    {state.products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (Current: {p.stock} {p.unit})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Quantity ({selectedProduct?.unit || 'unit'})
                    </label>
                    <input
                      type="number"
                      min="0.5"
                      step="0.5"
                      value={quantityStr}
                      onChange={(e) => {
                        setQuantityStr(e.target.value);
                        const q = parseFloat(e.target.value) || 0;
                        if (selectedProduct) {
                          setTotalCostStr(String(roundMoney(selectedProduct.purchasePrice * q)));
                        }
                      }}
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Total Cost (₹)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={totalCostStr}
                      onChange={(e) => setTotalCostStr(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono-num"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    value={dateStr}
                    onChange={(e) => setDateStr(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Notes (Optional)
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Batch or bill reference..."
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>

                {error && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
                    {error}
                  </div>
                )}

                <div className="flex justify-end gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleProceed}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-blue-900 text-white text-sm font-semibold"
                  >
                    Review Purchase
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-emerald-900">Supplier</span>
                    <span className="font-bold text-emerald-950">
                      {supplierName.trim() || 'Wholesale Supplier'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-emerald-900">Product</span>
                    <span className="font-bold text-emerald-950">
                      {selectedProduct?.name}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-emerald-900">Inventory Change</span>
                    <span className="font-bold font-mono-num text-emerald-800">
                      {selectedProduct?.stock} → {roundMoney((selectedProduct?.stock || 0) + qty)}{' '}
                      {selectedProduct?.unit}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-emerald-200">
                    <span className="text-emerald-900">Total Cost</span>
                    <span className="font-bold font-mono-num text-slate-900">
                      {formatINR(totalCost)}
                    </span>
                  </div>
                </div>

                {error && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
                    {error}
                  </div>
                )}

                <div className="flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setStep('form')}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirm}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Confirm &amp; Add Stock</span>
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
