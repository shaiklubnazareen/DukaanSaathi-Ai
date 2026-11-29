import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Edit3,
  Minus,
  Package,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { Product, ShopState } from '../types';
import { adjustProductStock, upsertProduct } from '../storage/shopStore';
import { formatINR, roundMoney } from '../utils/format';

interface InventoryViewProps {
  state: ShopState;
  onStateUpdated: (nextState: ShopState, message: string) => void;
}

export const InventoryView: React.FC<InventoryViewProps> = ({ state, onStateUpdated }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'low'>('all');

  // Add / Edit Product Modal
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [prodName, setProdName] = useState('');
  const [prodUnit, setProdUnit] = useState('pc');
  const [prodStock, setProdStock] = useState('0');
  const [prodPurchasePrice, setProdPurchasePrice] = useState('0');
  const [prodSellingPrice, setProdSellingPrice] = useState('0');
  const [prodThreshold, setProdThreshold] = useState('5');
  const [prodError, setProdError] = useState<string | null>(null);

  // Quick Stock Adjustment Modal (handles + and - with negative-stock confirmation)
  const [adjustProduct, setAdjustProduct] = useState<Product | null>(null);
  const [adjustMode, setAdjustMode] = useState<'add' | 'deduct'>('add');
  const [adjustQtyStr, setAdjustQtyStr] = useState('1');
  const [adjustReason, setAdjustReason] = useState('');
  const [allowNegative, setAllowNegative] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);

  const lowStockCount = state.products.filter((p) => p.stock <= p.lowStockThreshold).length;

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.products.filter((p) => {
      if (filterMode === 'low' && p.stock > p.lowStockThreshold) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.aliases.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [state.products, searchQuery, filterMode]);

  const openAddProduct = () => {
    setEditingId(undefined);
    setProdName('');
    setProdUnit('pack');
    setProdStock('0');
    setProdPurchasePrice('');
    setProdSellingPrice('');
    setProdThreshold('5');
    setProdError(null);
    setProductModalOpen(true);
  };

  const openEditProduct = (prod: Product) => {
    setEditingId(prod.id);
    setProdName(prod.name);
    setProdUnit(prod.unit);
    setProdStock(String(prod.stock));
    setProdPurchasePrice(String(prod.purchasePrice));
    setProdSellingPrice(String(prod.sellingPrice));
    setProdThreshold(String(prod.lowStockThreshold));
    setProdError(null);
    setProductModalOpen(true);
  };

  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    setProdError(null);
    const stock = parseFloat(prodStock);
    const purchasePrice = parseFloat(prodPurchasePrice);
    const sellingPrice = parseFloat(prodSellingPrice);
    const lowStockThreshold = parseFloat(prodThreshold);

    if (!prodName.trim()) {
      setProdError('Product name is required.');
      return;
    }
    if (Number.isNaN(purchasePrice) || purchasePrice < 0 || Number.isNaN(sellingPrice) || sellingPrice < 0) {
      setProdError('Enter valid non-negative purchase and selling prices.');
      return;
    }

    const existing = editingId ? state.products.find((p) => p.id === editingId) : undefined;
    const res = upsertProduct(state, {
      id: editingId,
      name: prodName.trim(),
      aliases: existing?.aliases || [prodName.trim().toLowerCase()],
      unit: prodUnit.trim() || 'pc',
      stock: Number.isNaN(stock) ? 0 : stock,
      purchasePrice,
      sellingPrice,
      lowStockThreshold: Number.isNaN(lowStockThreshold) ? 5 : lowStockThreshold,
    });

    if (!res.ok) {
      setProdError(res.error || 'Could not save product.');
      return;
    }
    setProductModalOpen(false);
    onStateUpdated(res.state, `${editingId ? 'Updated' : 'Added'} product ${prodName.trim()}.`);
  };

  const openAdjustModal = (prod: Product, mode: 'add' | 'deduct') => {
    setAdjustProduct(prod);
    setAdjustMode(mode);
    setAdjustQtyStr('1');
    setAdjustReason(mode === 'add' ? 'Manual restock' : 'Damaged / manual deduction');
    setAllowNegative(false);
    setAdjustError(null);
  };

  const previewNextStock = useMemo(() => {
    if (!adjustProduct) return 0;
    const qty = parseFloat(adjustQtyStr) || 0;
    const delta = adjustMode === 'add' ? qty : -qty;
    return roundMoney(adjustProduct.stock + delta);
  }, [adjustProduct, adjustMode, adjustQtyStr]);

  const handleConfirmAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustProduct) return;
    setAdjustError(null);
    const qty = parseFloat(adjustQtyStr);
    if (Number.isNaN(qty) || qty <= 0) {
      setAdjustError('Quantity must be greater than 0.');
      return;
    }
    const delta = adjustMode === 'add' ? qty : -qty;
    if (adjustProduct.stock + delta < 0 && !allowNegative) {
      setAdjustError(
        `This deduction makes stock negative (${adjustProduct.stock + delta} ${adjustProduct.unit}). Tick the confirmation box below to allow negative stock.`
      );
      return;
    }

    const res = adjustProductStock(state, adjustProduct.id, delta, adjustReason, allowNegative);
    if (!res.ok) {
      setAdjustError(res.error || 'Could not adjust stock.');
      return;
    }

    setAdjustProduct(null);
    onStateUpdated(
      res.state,
      `Updated ${adjustProduct.name} stock (${delta > 0 ? `+${delta}` : delta} ${adjustProduct.unit}).`
    );
  };

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900">Inventory &amp; Stock</h2>
            <p className="text-xs sm:text-sm text-slate-500">
              {state.products.length} products · {lowStockCount} low-stock alert(s)
            </p>
          </div>
          <button
            type="button"
            onClick={openAddProduct}
            className="min-h-[46px] px-5 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Product</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search products (rice, sugar, oil, chawal)..."
              className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-slate-300 text-sm focus:border-blue-800 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors ${
                filterMode === 'all' ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              All ({state.products.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('low')}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors ${
                filterMode === 'low' ? 'bg-white text-amber-800 shadow-xs' : 'text-slate-600'
              }`}
            >
              Low Stock ({lowStockCount})
            </button>
          </div>
        </div>
      </div>

      {/* Product Grid / Cards */}
      {filteredProducts.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
          <Package className="w-10 h-10 text-slate-300 mx-auto" />
          <div className="text-base font-semibold text-slate-800">No matching products</div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredProducts.map((prod) => {
            const isLow = prod.stock <= prod.lowStockThreshold;
            const isNegative = prod.stock < 0;
            return (
              <div
                key={prod.id}
                className={`bg-white border rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 ${
                  isNegative
                    ? 'border-red-300 bg-red-50/30'
                    : isLow
                      ? 'border-amber-300 bg-amber-50/30'
                      : 'border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                        {prod.name}
                      </h3>
                      {(isLow || isNegative) && (
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            isNegative ? 'text-red-700' : 'text-amber-800'
                          }`}
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {isNegative ? 'Negative Stock' : 'Low Stock'}
                        </span>
                      )}
                    </div>
                    <div className="text-xs sm:text-sm text-slate-500 mt-1 font-mono-num">
                      Buy {formatINR(prod.purchasePrice)} · Sell {formatINR(prod.sellingPrice)} /{' '}
                      {prod.unit}
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      Low-stock alert at ≤ {prod.lowStockThreshold} {prod.unit}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div
                      className={`text-xl sm:text-2xl font-extrabold font-mono-num ${
                        isNegative
                          ? 'text-red-700'
                          : isLow
                            ? 'text-amber-800'
                            : 'text-emerald-700'
                      }`}
                    >
                      {prod.stock} {prod.unit}
                    </div>
                    <div className="text-[11px] text-slate-500">In Stock</div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openAdjustModal(prod, 'add')}
                      className="min-h-[42px] px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs sm:text-sm font-semibold flex items-center gap-1"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openAdjustModal(prod, 'deduct')}
                      className="min-h-[42px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-semibold flex items-center gap-1"
                    >
                      <Minus className="w-4 h-4" />
                      <span>Deduct</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => openEditProduct(prod)}
                    className="min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs sm:text-sm font-medium text-slate-700 flex items-center gap-1.5"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Product Modal */}
      {productModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveProduct}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {editingId ? 'Edit Product' : 'Add New Product'}
              </h3>
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  placeholder="e.g. Toor Dal"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Unit</label>
                <input
                  type="text"
                  value={prodUnit}
                  onChange={(e) => setProdUnit(e.target.value)}
                  placeholder="kg, bag, pack, L, pc"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Current Stock
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={prodStock}
                  onChange={(e) => setProdStock(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono-num"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Purchase Cost (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  required
                  value={prodPurchasePrice}
                  onChange={(e) => setProdPurchasePrice(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono-num"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Selling Price (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  required
                  value={prodSellingPrice}
                  onChange={(e) => setProdSellingPrice(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono-num"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Low-Stock Warning Threshold
                </label>
                <input
                  type="number"
                  min="0"
                  value={prodThreshold}
                  onChange={(e) => setProdThreshold(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono-num"
                />
              </div>
            </div>

            {prodError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
                {prodError}
              </div>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-5 py-2 rounded-xl bg-blue-900 text-white text-sm font-semibold"
              >
                Save Product
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quick Stock Add / Deduct Modal */}
      {adjustProduct && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmAdjustment}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {adjustMode === 'add' ? 'Add Stock' : 'Deduct Stock'}: {adjustProduct.name}
              </h3>
              <button
                type="button"
                onClick={() => setAdjustProduct(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-sm flex justify-between font-mono-num">
              <span>Current: {adjustProduct.stock} {adjustProduct.unit}</span>
              <span className={previewNextStock < 0 ? 'text-red-700 font-bold' : 'font-bold text-slate-900'}>
                After: {previewNextStock} {adjustProduct.unit}
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Quantity ({adjustProduct.unit})
              </label>
              <input
                type="number"
                min="0.5"
                step="0.5"
                required
                value={adjustQtyStr}
                onChange={(e) => setAdjustQtyStr(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-base font-mono-num"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Reason</label>
              <input
                type="text"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>

            {previewNextStock < 0 && (
              <label className="flex items-start gap-3 p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowNegative}
                  onChange={(e) => setAllowNegative(e.target.checked)}
                  className="mt-1 w-4 h-4 accent-red-700"
                />
                <span>
                  Stock will go below 0 ({previewNextStock} {adjustProduct.unit}). Confirm negative
                  stock override.
                </span>
              </label>
            )}

            {adjustError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
                {adjustError}
              </div>
            )}

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setAdjustProduct(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-5 py-2 rounded-xl bg-blue-900 text-white text-sm font-semibold"
              >
                Confirm Stock Update
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
