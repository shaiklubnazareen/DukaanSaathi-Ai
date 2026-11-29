import React, { useState } from 'react';
import { CheckCircle2, Plus, Wallet, X } from 'lucide-react';
import { ExpenseCategory, ShopState } from '../types';
import { commitConfirmedExpense } from '../storage/shopStore';
import {
  formatDateTime,
  formatINR,
  makeId,
  roundMoney,
  toLocalDateInputValue,
} from '../utils/format';

interface ExpensesViewProps {
  state: ShopState;
  onStateUpdated: (nextState: ShopState, message: string) => void;
}

const CATEGORIES: ExpenseCategory[] = [
  'Rent',
  'Electricity',
  'Transport',
  'Staff',
  'Maintenance',
  'Miscellaneous',
];

export const ExpensesView: React.FC<ExpensesViewProps> = ({ state, onStateUpdated }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [step, setStep] = useState<'form' | 'confirm'>('form');
  const [token, setToken] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('Transport');
  const [amountStr, setAmountStr] = useState('');
  const [dateStr, setDateStr] = useState(toLocalDateInputValue());
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const openModal = () => {
    setToken(makeId('exp'));
    setCategory('Transport');
    setAmountStr('');
    setDateStr(toLocalDateInputValue());
    setNotes('');
    setError(null);
    setStep('form');
    setModalOpen(true);
  };

  const amount = parseFloat(amountStr) || 0;

  const handleProceed = () => {
    setError(null);
    if (amount <= 0) {
      setError('Expense amount must be greater than ₹0.');
      return;
    }
    setStep('confirm');
  };

  const handleConfirm = () => {
    const isoDate = dateStr ? new Date(`${dateStr}T12:00:00`).toISOString() : undefined;
    const res = commitConfirmedExpense(state, {
      submissionToken: token,
      category,
      amount,
      date: isoDate,
      notes: notes.trim() || `${category} expense`,
      source: 'manual',
    });
    if (!res.ok) {
      setError(res.error || 'Could not save expense.');
      return;
    }
    setModalOpen(false);
    onStateUpdated(res.state, `Recorded ${category} expense of ${formatINR(amount)}.`);
  };

  const totalExpenses = roundMoney(state.expenses.reduce((s, e) => s + e.amount, 0));

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900">Shop Expenses</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            {state.expenses.length} recorded expense(s) · Total{' '}
            <span className="font-mono-num font-semibold text-slate-800">
              {formatINR(totalExpenses)}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={openModal}
          className="min-h-[46px] px-5 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Add Expense</span>
        </button>
      </div>

      {/* Category Totals */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {CATEGORIES.map((cat) => {
          const sum = roundMoney(
            state.expenses
              .filter((e) => e.category === cat)
              .reduce((acc, e) => acc + e.amount, 0)
          );
          return (
            <div key={cat} className="bg-white border border-slate-200 rounded-2xl p-3.5">
              <div className="text-xs text-slate-500">{cat}</div>
              <div className="mt-1 text-lg font-bold text-slate-900 font-mono-num">
                {formatINR(sum)}
              </div>
            </div>
          );
        })}
      </div>

      {/* Expense History */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {state.expenses.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Wallet className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-base font-semibold text-slate-800">No expenses recorded yet</div>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {state.expenses.map((exp) => (
              <div
                key={exp.id}
                className="px-5 py-4 flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="text-sm sm:text-base font-bold text-slate-900">
                    {exp.category}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 truncate">
                    {exp.notes} · {formatDateTime(exp.date)}
                  </div>
                </div>
                <div className="text-base font-bold text-amber-800 font-mono-num shrink-0">
                  {formatINR(exp.amount)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Add Expense Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {step === 'form' ? 'Add Shop Expense' : 'Confirm Expense'}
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
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Amount (₹)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={amountStr}
                      onChange={(e) => setAmountStr(e.target.value)}
                      placeholder="e.g. 350"
                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm font-mono-num"
                    />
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
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Auto fare from wholesale market"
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
                    Review Expense
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-amber-900">Category</span>
                    <span className="font-bold text-amber-950">{category}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-amber-900">Notes</span>
                    <span className="font-medium text-amber-950">
                      {notes.trim() || `${category} expense`}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-amber-200">
                    <span className="text-amber-900">Amount</span>
                    <span className="font-bold font-mono-num text-amber-950">
                      {formatINR(amount)}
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
                    <span>Confirm &amp; Save</span>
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
