import React, { useMemo, useState } from 'react';
import { BarChart3, Package } from 'lucide-react';
import { ShopState } from '../types';
import {
  formatINR,
  isSameLocalDay,
  isSameLocalMonth,
  isWithinLastDays,
  roundMoney,
} from '../utils/format';

interface ReportsViewProps {
  state: ShopState;
}

type ReportRange = 'today' | 'week' | 'month' | 'all';

export const ReportsView: React.FC<ReportsViewProps> = ({ state }) => {
  const [range, setRange] = useState<ReportRange>('month');

  const summary = useMemo(() => {
    const confirmedSales = state.sales.filter((s) => s.confirmed);
    const confirmedRepayments = state.repayments.filter((r) => r.confirmed);
    const confirmedExpenses = state.expenses.filter((e) => e.confirmed);

    const inRange = (iso: string) => {
      if (range === 'today') return isSameLocalDay(iso);
      if (range === 'week') return isWithinLastDays(iso, 7);
      if (range === 'month') return isSameLocalMonth(iso);
      return true;
    };

    const dailySales = roundMoney(
      confirmedSales.filter((s) => isSameLocalDay(s.date)).reduce((a, b) => a + b.totalAmount, 0)
    );
    const weeklySales = roundMoney(
      confirmedSales.filter((s) => isWithinLastDays(s.date, 7)).reduce((a, b) => a + b.totalAmount, 0)
    );
    const monthlySales = roundMoney(
      confirmedSales.filter((s) => isSameLocalMonth(s.date)).reduce((a, b) => a + b.totalAmount, 0)
    );

    const periodSales = confirmedSales.filter((s) => inRange(s.date));
    const periodRepayments = confirmedRepayments.filter((r) => inRange(r.date));
    const periodExpenses = confirmedExpenses.filter((e) => inRange(e.date));

    const salesRevenue = roundMoney(periodSales.reduce((a, b) => a + b.totalAmount, 0));
    const cashFromSales = roundMoney(periodSales.reduce((a, b) => a + b.cashPaid, 0));
    const udhaarGiven = roundMoney(periodSales.reduce((a, b) => a + b.udhaarAmount, 0));
    const udhaarCollected = roundMoney(periodRepayments.reduce((a, b) => a + b.amount, 0));
    const totalCashCollected = roundMoney(cashFromSales + udhaarCollected);
    const totalExpenses = roundMoney(periodExpenses.reduce((a, b) => a + b.amount, 0));

    // COGS based strictly on recorded purchaseCostPerUnit of sold items
    const estimatedCogs = roundMoney(
      periodSales.reduce(
        (sum, sale) =>
          sum +
          sale.items.reduce(
            (itemSum, it) => itemSum + it.quantity * it.purchaseCostPerUnit,
            0
          ),
        0
      )
    );
    const grossMargin = roundMoney(salesRevenue - estimatedCogs);
    const estimatedNetProfit = roundMoney(grossMargin - totalExpenses);

    // Stock Overview
    const totalStockUnits = roundMoney(state.products.reduce((s, p) => s + Math.max(0, p.stock), 0));
    const stockCostValue = roundMoney(
      state.products.reduce((s, p) => s + Math.max(0, p.stock) * p.purchasePrice, 0)
    );
    const stockRetailValue = roundMoney(
      state.products.reduce((s, p) => s + Math.max(0, p.stock) * p.sellingPrice, 0)
    );
    const lowStockItems = state.products.filter((p) => p.stock <= p.lowStockThreshold);

    return {
      dailySales,
      weeklySales,
      monthlySales,
      salesCount: periodSales.length,
      salesRevenue,
      cashFromSales,
      udhaarGiven,
      udhaarCollected,
      totalCashCollected,
      totalExpenses,
      estimatedCogs,
      grossMargin,
      estimatedNetProfit,
      totalStockUnits,
      stockCostValue,
      stockRetailValue,
      lowStockItems,
    };
  }, [state, range]);

  const rangeTitle =
    range === 'today'
      ? 'Today'
      : range === 'week'
        ? 'Last 7 Days'
        : range === 'month'
          ? 'This Month'
          : 'All Time';

  return (
    <div className="space-y-6">
      {/* Sales Cadence Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="text-xs sm:text-sm text-slate-500">Daily Sales (Today)</div>
          <div className="mt-1 text-2xl sm:text-3xl font-bold text-slate-900 font-mono-num">
            {formatINR(summary.dailySales)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="text-xs sm:text-sm text-slate-500">Weekly Sales (7 Days)</div>
          <div className="mt-1 text-2xl sm:text-3xl font-bold text-slate-900 font-mono-num">
            {formatINR(summary.weeklySales)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="text-xs sm:text-sm text-slate-500">Monthly Sales</div>
          <div className="mt-1 text-2xl sm:text-3xl font-bold text-blue-950 font-mono-num">
            {formatINR(summary.monthlySales)}
          </div>
        </div>
      </section>

      {/* Period Filter & Detailed Breakdown */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BarChart3 className="w-5 h-5 text-blue-900" />
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Financial Summary ({rangeTitle})
              </h2>
              <p className="text-xs text-slate-500">
                Calculated strictly from locally confirmed records with zero double-counting.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start">
            {(
              [
                { id: 'today', label: 'Today' },
                { id: 'week', label: '7 Days' },
                { id: 'month', label: 'Month' },
                { id: 'all', label: 'All Time' },
              ] as { id: ReportRange; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`min-h-[38px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  range === opt.id ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4">
            <div className="text-xs text-emerald-800 font-medium">Cash Collected</div>
            <div className="mt-1 text-xl sm:text-2xl font-bold text-emerald-800 font-mono-num">
              {formatINR(summary.totalCashCollected)}
            </div>
            <div className="mt-1 text-[11px] text-emerald-800">
              Sales {formatINR(summary.cashFromSales)} + Repaid {formatINR(summary.udhaarCollected)}
            </div>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4">
            <div className="text-xs text-blue-900 font-medium">Udhaar Given</div>
            <div className="mt-1 text-xl sm:text-2xl font-bold text-blue-950 font-mono-num">
              {formatINR(summary.udhaarGiven)}
            </div>
            <div className="mt-1 text-[11px] text-blue-800">
              Collected in period: {formatINR(summary.udhaarCollected)}
            </div>
          </div>

          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
            <div className="text-xs text-amber-900 font-medium">Expenses</div>
            <div className="mt-1 text-xl sm:text-2xl font-bold text-amber-900 font-mono-num">
              {formatINR(summary.totalExpenses)}
            </div>
            <div className="mt-1 text-[11px] text-amber-800">Operating shop expenses</div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-600 font-medium">Estimated Net Profit</div>
            <div
              className={`mt-1 text-xl sm:text-2xl font-bold font-mono-num ${
                summary.estimatedNetProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {formatINR(summary.estimatedNetProfit)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Based on product purchase costs
            </div>
          </div>
        </div>

        {/* Profit Calculation Breakdown */}
        <div className="border border-slate-200 rounded-2xl divide-y divide-slate-100 text-sm">
          <div className="px-4 py-3 flex justify-between">
            <span className="text-slate-600">
              Confirmed Sales Revenue ({summary.salesCount} bills)
            </span>
            <span className="font-bold font-mono-num text-slate-900">
              {formatINR(summary.salesRevenue)}
            </span>
          </div>
          <div className="px-4 py-3 flex justify-between">
            <span className="text-slate-600">Estimated Cost of Goods Sold (Purchase Cost)</span>
            <span className="font-semibold font-mono-num text-slate-700">
              −{formatINR(summary.estimatedCogs)}
            </span>
          </div>
          <div className="px-4 py-3 flex justify-between">
            <span className="text-slate-600">Gross Product Margin</span>
            <span className="font-bold font-mono-num text-slate-900">
              {formatINR(summary.grossMargin)}
            </span>
          </div>
          <div className="px-4 py-3 flex justify-between">
            <span className="text-slate-600">Confirmed Operating Expenses</span>
            <span className="font-semibold font-mono-num text-amber-800">
              −{formatINR(summary.totalExpenses)}
            </span>
          </div>
          <div className="px-4 py-3 flex justify-between bg-slate-50">
            <span className="font-bold text-slate-900">Estimated Profit ({rangeTitle})</span>
            <span
              className={`font-extrabold font-mono-num ${
                summary.estimatedNetProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {formatINR(summary.estimatedNetProfit)}
            </span>
          </div>
        </div>
      </section>

      {/* Stock Valuation Overview */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <Package className="w-5 h-5 text-blue-900" />
          <h3 className="text-lg font-bold text-slate-900">Stock Overview</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500">Inventory Valuation (Cost Price)</div>
            <div className="mt-1 text-xl font-bold font-mono-num text-slate-900">
              {formatINR(summary.stockCostValue)}
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500">Expected Retail Value (Selling Price)</div>
            <div className="mt-1 text-xl font-bold font-mono-num text-blue-950">
              {formatINR(summary.stockRetailValue)}
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500">Products Below Threshold</div>
            <div className="mt-1 text-xl font-bold font-mono-num text-amber-800">
              {summary.lowStockItems.length} of {state.products.length}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
