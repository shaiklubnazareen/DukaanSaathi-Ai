import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpenCheck,
  FileText,
  MessageSquareText,
  Mic,
  Package,
  Plus,
  ShoppingBag,
  Sparkles,
  Truck,
  Wallet,
} from 'lucide-react';
import { NavSection, ShopState } from '../types';
import { formatDateTime, formatINR, isSameLocalDay, roundMoney } from '../utils/format';

interface DashboardViewProps {
  state: ShopState;
  onNavigate: (section: NavSection) => void;
  onLaunchVoiceWithSample: (sampleTranscript?: string) => void;
  onOpenBill: (billId: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  state,
  onNavigate,
  onLaunchVoiceWithSample,
  onOpenBill,
}) => {
  const todaySalesList = state.sales.filter((s) => s.confirmed && isSameLocalDay(s.date));
  const todaySalesTotal = roundMoney(todaySalesList.reduce((sum, s) => sum + s.totalAmount, 0));
  const todaySalesCash = roundMoney(todaySalesList.reduce((sum, s) => sum + s.cashPaid, 0));
  const todayRepaymentsCash = roundMoney(
    state.repayments
      .filter((r) => r.confirmed && isSameLocalDay(r.date))
      .reduce((sum, r) => sum + r.amount, 0)
  );
  const todayCashReceived = roundMoney(todaySalesCash + todayRepaymentsCash);
  const todayUdhaarGiven = roundMoney(todaySalesList.reduce((sum, s) => sum + s.udhaarAmount, 0));
  const totalOutstandingUdhaar = roundMoney(
    state.customers.reduce((sum, c) => sum + c.outstandingUdhaar, 0)
  );
  const totalProducts = state.products.length;
  const lowStockProducts = state.products.filter((p) => p.stock <= p.lowStockThreshold);

  // Unified recent confirmed transactions feed
  const recentFeed = [
    ...state.sales.map((s) => ({
      id: s.id,
      type: 'Sale' as const,
      title: `${s.customerName} · ${s.items.map((i) => `${i.quantity} ${i.productName}`).join(', ')}`,
      subtitle: `${formatDateTime(s.date)} · ${s.invoiceNumber} · ${
        s.udhaarAmount > 0 ? `Cash ${formatINR(s.cashPaid)} / Udhaar ${formatINR(s.udhaarAmount)}` : `Paid ${formatINR(s.cashPaid)}`
      }`,
      amount: s.totalAmount,
      tone: 'positive' as const,
      billId: s.billId,
      date: s.date,
    })),
    ...state.repayments.map((r) => ({
      id: r.id,
      type: 'Udhaar Paid' as const,
      title: `${r.customerName} repaid udhaar`,
      subtitle: `${formatDateTime(r.date)} · ${r.paymentMethod.toUpperCase()}`,
      amount: r.amount,
      tone: 'positive' as const,
      billId: undefined,
      date: r.date,
    })),
    ...state.purchases.map((p) => ({
      id: p.id,
      type: 'Purchase' as const,
      title: `Restocked ${p.quantity} ${p.unit} ${p.productName}`,
      subtitle: `${formatDateTime(p.date)} · ${p.supplierName}`,
      amount: p.totalCost,
      tone: 'neutral' as const,
      billId: undefined,
      date: p.date,
    })),
    ...state.expenses.map((e) => ({
      id: e.id,
      type: 'Expense' as const,
      title: `${e.category} · ${e.notes}`,
      subtitle: formatDateTime(e.date),
      amount: e.amount,
      tone: 'warning' as const,
      billId: undefined,
      date: e.date,
    })),
  ]
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 6);

  const demoCommand =
    'Ramesh bought two rice bags for 1200 rupees. He paid 700 cash and will pay 500 tomorrow.';

  return (
    <div className="space-y-6">
      {/* Primary Voice Hero Card */}
      <section className="bg-blue-950 text-white rounded-3xl p-6 sm:p-8 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <p className="text-xs sm:text-sm font-medium text-blue-200">
              {state.shopName} · Offline-Ready Kirana Ledger
            </p>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-balance">
              Speak Once. Update Everything.
            </h2>
            <p className="text-sm sm:text-base text-blue-100 leading-relaxed">
              Record sales, customer udhaar, stock updates, and printable bills in English, Hindi,
              or Telugu—always reviewed by you before saving.
            </p>
            <div className="pt-2 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onLaunchVoiceWithSample(demoCommand)}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium flex items-center gap-2 transition-colors border border-white/15"
              >
                <Sparkles className="w-4 h-4 text-emerald-300 shrink-0" />
                <span>Try Demo Voice Command</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('ask')}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-transparent hover:bg-white/10 text-blue-100 text-sm font-medium flex items-center gap-2 transition-colors border border-white/15"
              >
                <MessageSquareText className="w-4 h-4 shrink-0" />
                <span>Ask My Shop</span>
              </button>
            </div>
          </div>

          {/* Large Prominent Microphone Button */}
          <div className="flex flex-col items-center shrink-0">
            <button
              type="button"
              onClick={() => onLaunchVoiceWithSample()}
              className="w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-white text-blue-950 hover:bg-blue-50 active:scale-[0.97] transition-all flex flex-col items-center justify-center gap-1.5 shadow-lg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-300"
              aria-label="Open Voice Assistant Microphone"
            >
              <Mic className="w-9 h-9 sm:w-10 sm:h-10 text-blue-900" />
              <span className="text-xs font-bold tracking-tight">Tap to Speak</span>
            </button>
          </div>
        </div>
      </section>

      {/* Core Today & Shop Summary KPIs */}
      <section aria-label="Shop summary metrics">
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => onNavigate('sales')}
            className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 text-left hover:border-blue-300 transition-colors"
          >
            <div className="text-xs sm:text-sm font-medium text-slate-500">Today&apos;s Sales</div>
            <div className="mt-1.5 text-2xl sm:text-3xl font-bold text-slate-900 font-mono-num">
              {formatINR(todaySalesTotal)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {todaySalesList.length} confirmed bill{todaySalesList.length === 1 ? '' : 's'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 text-left hover:border-blue-300 transition-colors"
          >
            <div className="text-xs sm:text-sm font-medium text-slate-500">Cash Received Today</div>
            <div className="mt-1.5 text-2xl sm:text-3xl font-bold text-emerald-700 font-mono-num">
              {formatINR(todayCashReceived)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Sales {formatINR(todaySalesCash)} · Repaid {formatINR(todayRepaymentsCash)}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('udhaar')}
            className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 text-left hover:border-blue-300 transition-colors"
          >
            <div className="text-xs sm:text-sm font-medium text-slate-500">Udhaar Given Today</div>
            <div className="mt-1.5 text-2xl sm:text-3xl font-bold text-blue-900 font-mono-num">
              {formatINR(todayUdhaarGiven)}
            </div>
            <div className="mt-1 text-xs text-slate-500">New credit issued today</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('udhaar')}
            className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 text-left hover:border-blue-300 transition-colors"
          >
            <div className="text-xs sm:text-sm font-medium text-slate-500">Outstanding Udhaar</div>
            <div className="mt-1.5 text-2xl sm:text-3xl font-bold text-slate-900 font-mono-num">
              {formatINR(totalOutstandingUdhaar)}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {state.customers.filter((c) => c.outstandingUdhaar > 0).length} customer(s) owe
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 text-left hover:border-blue-300 transition-colors"
          >
            <div className="text-xs sm:text-sm font-medium text-slate-500">Total Products</div>
            <div className="mt-1.5 text-2xl sm:text-3xl font-bold text-slate-900 font-mono-num">
              {totalProducts}
            </div>
            <div className="mt-1 text-xs text-slate-500">Active kirana items</div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className={`border rounded-2xl p-4 sm:p-5 text-left transition-colors ${
              lowStockProducts.length > 0
                ? 'bg-amber-50/70 border-amber-200 hover:border-amber-400'
                : 'bg-white border-slate-200 hover:border-blue-300'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-medium text-slate-600">Low-Stock Items</span>
              {lowStockProducts.length > 0 && (
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              )}
            </div>
            <div
              className={`mt-1.5 text-2xl sm:text-3xl font-bold font-mono-num ${
                lowStockProducts.length > 0 ? 'text-amber-800' : 'text-emerald-700'
              }`}
            >
              {lowStockProducts.length}
            </div>
            <div className="mt-1 text-xs text-slate-600 truncate">
              {lowStockProducts.length > 0
                ? lowStockProducts.map((p) => p.name).join(', ')
                : 'All stock healthy'}
            </div>
          </button>
        </div>
      </section>

      {/* Quick Action Buttons */}
      <section aria-label="Quick actions" className="space-y-3">
        <h3 className="text-base font-bold text-slate-900">Quick Actions</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
          {[
            { label: 'New Sale', icon: ShoppingBag, section: 'sales' as NavSection },
            { label: 'Voice Entry', icon: Mic, section: 'voice' as NavSection },
            { label: 'Receive Udhaar', icon: BookOpenCheck, section: 'udhaar' as NavSection },
            { label: 'Add Stock', icon: Truck, section: 'purchases' as NavSection },
            { label: 'Add Expense', icon: Wallet, section: 'expenses' as NavSection },
            { label: 'View Bills', icon: FileText, section: 'bills' as NavSection },
          ].map((action) => {
            const Icon = action.icon;
            return (
              <button
                key={action.label}
                type="button"
                onClick={() => onNavigate(action.section)}
                className="min-h-[56px] bg-white border border-slate-200 hover:border-blue-800 hover:bg-blue-50/40 rounded-2xl px-3.5 py-3 flex items-center gap-2.5 text-left transition-colors"
              >
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-900 flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
                <span className="text-sm font-semibold text-slate-800 truncate">{action.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Recent Transactions & Low Stock Alert Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <h3 className="text-base font-bold text-slate-900">Recent Confirmed Transactions</h3>
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="text-xs sm:text-sm font-semibold text-blue-900 hover:underline flex items-center gap-1 whitespace-nowrap"
            >
              <span>All Sales</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentFeed.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No confirmed transactions yet. Tap the microphone or New Sale to record your first
              entry.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentFeed.map((item) => (
                <div
                  key={item.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {item.title}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 truncate">
                      {item.type} · {item.subtitle}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`text-sm sm:text-base font-bold font-mono-num ${
                        item.tone === 'positive'
                          ? 'text-emerald-700'
                          : item.tone === 'warning'
                            ? 'text-amber-700'
                            : 'text-slate-900'
                      }`}
                    >
                      {formatINR(item.amount)}
                    </span>
                    {item.billId && (
                      <button
                        type="button"
                        onClick={() => onOpenBill(item.billId!)}
                        className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-medium text-blue-900 hover:bg-blue-50 whitespace-nowrap"
                      >
                        Bill
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Low Stock Watchlist */}
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900">Stock Alerts</h3>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs sm:text-sm font-semibold text-blue-900 hover:underline whitespace-nowrap"
            >
              Manage Stock
            </button>
          </div>
          <div className="p-4 flex-1 space-y-2.5">
            {lowStockProducts.length === 0 ? (
              <div className="py-6 text-center text-sm text-emerald-700 font-medium">
                All {totalProducts} products are above low-stock limits.
              </div>
            ) : (
              lowStockProducts.map((prod) => (
                <div
                  key={prod.id}
                  className="flex items-center justify-between gap-3 py-2.5 px-3 rounded-xl bg-amber-50 border border-amber-200"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">{prod.name}</div>
                    <div className="text-xs text-amber-800">
                      Alert below {prod.lowStockThreshold} {prod.unit}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold text-amber-900 font-mono-num">
                      {prod.stock} {prod.unit}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="p-4 border-t border-slate-100">
            <button
              type="button"
              onClick={() => onNavigate('purchases')}
              className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-900 text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Record Stock Purchase</span>
            </button>
          </div>
        </section>
      </div>

      {/* Shortcuts row for Desktop/Mobile */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="bg-white border border-slate-200 hover:border-blue-300 rounded-2xl p-4 flex items-center justify-between gap-4 text-left transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900">Inventory & Pricing</div>
              <div className="text-xs text-slate-500">
                Add products, update prices, adjust stock safely
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="bg-white border border-slate-200 hover:border-blue-300 rounded-2xl p-4 flex items-center justify-between gap-4 text-left transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <MessageSquareText className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900">Business Reports</div>
              <div className="text-xs text-slate-500">
                Daily, weekly, monthly totals & estimated profit
              </div>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
        </button>
      </section>
    </div>
  );
};
