import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  BookOpenCheck,
  CheckCircle2,
  Plus,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import { Customer, ShopState } from '../types';
import { addCustomer, commitConfirmedRepayment } from '../storage/shopStore';
import { formatDateTime, formatINR, makeId, roundMoney } from '../utils/format';

interface UdhaarViewProps {
  state: ShopState;
  onStateUpdated: (nextState: ShopState, message: string) => void;
}

export const UdhaarView: React.FC<UdhaarViewProps> = ({ state, onStateUpdated }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyWithBalance, setOnlyWithBalance] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    state.customers[0]?.id ?? null
  );

  // Add Customer Modal
  const [addCustOpen, setAddCustOpen] = useState(false);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custError, setCustError] = useState<string | null>(null);

  // Repayment Modal
  const [repayModalCustomer, setRepayModalCustomer] = useState<Customer | null>(null);
  const [repayAmountStr, setRepayAmountStr] = useState('');
  const [repayMethod, setRepayMethod] = useState<'cash' | 'upi'>('cash');
  const [repayNotes, setRepayNotes] = useState('');
  const [repayStep, setRepayStep] = useState<'form' | 'confirm'>('form');
  const [repayToken, setRepayToken] = useState('');
  const [repayError, setRepayError] = useState<string | null>(null);

  const sortedCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...state.customers]
      .filter((c) => {
        if (onlyWithBalance && c.outstandingUdhaar <= 0) return false;
        if (!q) return true;
        return c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q);
      })
      .sort((a, b) => b.outstandingUdhaar - a.outstandingUdhaar);
  }, [state.customers, searchQuery, onlyWithBalance]);

  const totalOutstanding = roundMoney(
    state.customers.reduce((s, c) => s + c.outstandingUdhaar, 0)
  );
  const topDebtor = [...state.customers].sort(
    (a, b) => b.outstandingUdhaar - a.outstandingUdhaar
  )[0];

  const activeCustomer =
    state.customers.find((c) => c.id === selectedCustomerId) || sortedCustomers[0] || null;

  const customerHistory = useMemo(() => {
    if (!activeCustomer) return [];
    const creditSales = state.sales
      .filter((s) => s.customerId === activeCustomer.id)
      .map((s) => ({
        id: s.id,
        date: s.date,
        kind: 'Sale' as const,
        description: `${s.invoiceNumber} · ${s.items
          .map((i) => `${i.quantity} ${i.productName}`)
          .join(', ')}`,
        total: s.totalAmount,
        paid: s.cashPaid,
        udhaarDelta: s.udhaarAmount,
      }));
    const payments = state.repayments
      .filter((r) => r.customerId === activeCustomer.id)
      .map((r) => ({
        id: r.id,
        date: r.date,
        kind: 'Repayment' as const,
        description: `Payment received (${r.paymentMethod.toUpperCase()})${
          r.notes ? ` · ${r.notes}` : ''
        }`,
        total: r.amount,
        paid: r.amount,
        udhaarDelta: -r.amount,
      }));

    return [...creditSales, ...payments].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
  }, [activeCustomer, state.sales, state.repayments]);

  const openRepayModal = (customer: Customer) => {
    setRepayModalCustomer(customer);
    setRepayAmountStr(customer.outstandingUdhaar > 0 ? String(customer.outstandingUdhaar) : '');
    setRepayMethod('cash');
    setRepayNotes('');
    setRepayStep('form');
    setRepayToken(makeId('repay'));
    setRepayError(null);
  };

  const handleProceedRepay = () => {
    setRepayError(null);
    const amt = parseFloat(repayAmountStr);
    if (Number.isNaN(amt) || amt <= 0) {
      setRepayError('Enter a valid repayment amount greater than ₹0.');
      return;
    }
    setRepayStep('confirm');
  };

  const handleConfirmRepay = () => {
    if (!repayModalCustomer) return;
    const amt = roundMoney(parseFloat(repayAmountStr));
    const result = commitConfirmedRepayment(state, {
      submissionToken: repayToken,
      customerId: repayModalCustomer.id,
      amount: amt,
      paymentMethod: repayMethod,
      notes: repayNotes,
      source: 'manual',
    });
    if (!result.ok) {
      setRepayError(result.error || 'Could not record repayment.');
      return;
    }
    setRepayModalCustomer(null);
    onStateUpdated(
      result.state,
      `Recorded ${formatINR(amt)} repayment from ${repayModalCustomer.name}. Balance updated.`
    );
  };

  const handleAddCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    setCustError(null);
    const res = addCustomer(state, custName, custPhone);
    if (!res.ok) {
      setCustError(res.error || 'Could not add customer.');
      return;
    }
    setAddCustOpen(false);
    setCustName('');
    setCustPhone('');
    setSelectedCustomerId(res.createdId || null);
    onStateUpdated(res.state, `Added customer ${custName.trim()}.`);
  };

  return (
    <div className="space-y-5">
      {/* Udhaar Summary Banner */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="text-xs sm:text-sm font-medium text-slate-500">
            Total Outstanding Udhaar
          </div>
          <div className="mt-1 text-2xl sm:text-3xl font-bold text-blue-950 font-mono-num">
            {formatINR(totalOutstanding)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Across {state.customers.filter((c) => c.outstandingUdhaar > 0).length} active customer(s)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="text-xs sm:text-sm font-medium text-slate-500">
            Highest Outstanding Balance
          </div>
          <div className="mt-1 text-2xl sm:text-3xl font-bold text-slate-900 font-mono-num">
            {topDebtor ? formatINR(topDebtor.outstandingUdhaar) : '₹0'}
          </div>
          <div className="mt-1 text-xs text-slate-600 truncate">
            {topDebtor && topDebtor.outstandingUdhaar > 0
              ? `Customer: ${topDebtor.name}`
              : 'No pending udhaar'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-2">
          <div className="text-xs sm:text-sm font-medium text-slate-500">Customer Directory</div>
          <button
            type="button"
            onClick={() => {
              setCustError(null);
              setAddCustOpen(true);
            }}
            className="min-h-[46px] px-4 py-2 rounded-xl bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold flex items-center justify-center gap-2"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add Customer</span>
          </button>
        </div>
      </div>

      {/* Customer List + Detail Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Customer List */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search customer name or phone..."
                className="w-full min-h-[42px] pl-10 pr-3 rounded-xl border border-slate-300 text-sm focus:border-blue-800 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setOnlyWithBalance(false)}
                className={`flex-1 min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                  !onlyWithBalance ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                All Customers
              </button>
              <button
                type="button"
                onClick={() => setOnlyWithBalance(true)}
                className={`flex-1 min-h-[36px] rounded-lg text-xs font-semibold transition-colors ${
                  onlyWithBalance ? 'bg-white text-blue-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Pending Balance Only
              </button>
            </div>
          </div>

          {sortedCustomers.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No customers found.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {sortedCustomers.map((cust) => {
                const selected = activeCustomer?.id === cust.id;
                return (
                  <div
                    key={cust.id}
                    className={`px-4 py-3.5 flex items-center justify-between gap-3 transition-colors ${
                      selected ? 'bg-blue-50/75' : 'hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedCustomerId(cust.id)}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="text-sm sm:text-base font-bold text-slate-900 truncate">
                        {cust.name}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {cust.phone || 'No phone saved'}
                      </div>
                    </button>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="text-right">
                        <div
                          className={`text-sm sm:text-base font-bold font-mono-num ${
                            cust.outstandingUdhaar > 0 ? 'text-blue-900' : 'text-emerald-700'
                          }`}
                        >
                          {formatINR(cust.outstandingUdhaar)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {cust.outstandingUdhaar > 0 ? 'Due' : 'Settled'}
                        </div>
                      </div>
                      {cust.outstandingUdhaar > 0 && (
                        <button
                          type="button"
                          onClick={() => openRepayModal(cust)}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold whitespace-nowrap"
                        >
                          Receive
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Selected Customer Transaction History */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {!activeCustomer ? (
            <div className="p-10 text-center space-y-2">
              <BookOpenCheck className="w-10 h-10 text-slate-300 mx-auto" />
              <div className="text-base font-semibold text-slate-800">Select a customer</div>
            </div>
          ) : (
            <>
              <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">{activeCustomer.name}</h3>
                  <p className="text-xs sm:text-sm text-slate-500">
                    {activeCustomer.phone ? `Phone: ${activeCustomer.phone} · ` : ''}
                    Outstanding Udhaar:{' '}
                    <strong className="font-mono-num text-blue-900">
                      {formatINR(activeCustomer.outstandingUdhaar)}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openRepayModal(activeCustomer)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <ArrowDownLeft className="w-4 h-4" />
                  <span>Record Repayment</span>
                </button>
              </div>

              {customerHistory.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No sales or repayments recorded for {activeCustomer.name} yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {customerHistory.map((entry) => (
                    <div
                      key={entry.id}
                      className="px-5 py-3.5 flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {entry.description}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {entry.kind} · {formatDateTime(entry.date)}
                        </div>
                      </div>
                      <div className="text-right shrink-0 font-mono-num">
                        {entry.kind === 'Repayment' ? (
                          <div className="text-sm font-bold text-emerald-700">
                            −{formatINR(entry.paid)} Udhaar
                          </div>
                        ) : (
                          <>
                            <div className="text-sm font-bold text-slate-900">
                              Bill {formatINR(entry.total)}
                            </div>
                            <div className="text-xs text-slate-500">
                              Paid {formatINR(entry.paid)}
                              {entry.udhaarDelta > 0 && (
                                <span className="text-blue-900 font-semibold">
                                  {' '}
                                  · +{formatINR(entry.udhaarDelta)} Udhaar
                                </span>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Add Customer Modal */}
      {addCustOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleAddCustomer}
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">Add New Customer</h3>
              <button
                type="button"
                onClick={() => setAddCustOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Customer Name *
              </label>
              <input
                type="text"
                required
                value={custName}
                onChange={(e) => setCustName(e.target.value)}
                placeholder="e.g. Mahesh"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Phone Number (Optional)
              </label>
              <input
                type="tel"
                value={custPhone}
                onChange={(e) => setCustPhone(e.target.value)}
                placeholder="e.g. 98480 00000"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </div>
            {custError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
                {custError}
              </div>
            )}
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setAddCustOpen(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-5 py-2 rounded-xl bg-blue-900 text-white text-sm font-semibold flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Save Customer</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Repayment Modal */}
      {repayModalCustomer && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {repayStep === 'form' ? 'Record Udhaar Repayment' : 'Confirm Repayment'}
              </h3>
              <button
                type="button"
                onClick={() => setRepayModalCustomer(null)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {repayStep === 'form' ? (
              <div className="space-y-4">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-sm flex justify-between">
                  <span className="text-slate-600">{repayModalCustomer.name}&apos;s Balance</span>
                  <span className="font-bold font-mono-num text-blue-900">
                    {formatINR(repayModalCustomer.outstandingUdhaar)}
                  </span>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Amount Received (₹)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={repayAmountStr}
                    onChange={(e) => setRepayAmountStr(e.target.value)}
                    className="w-full min-h-[46px] rounded-xl border border-slate-300 px-3 text-base font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Payment Mode
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['cash', 'upi'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setRepayMethod(m)}
                        className={`min-h-[44px] rounded-xl border text-sm font-semibold uppercase ${
                          repayMethod === m
                            ? 'bg-blue-900 border-blue-900 text-white'
                            : 'bg-white border-slate-300 text-slate-700'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={repayNotes}
                    onChange={(e) => setRepayNotes(e.target.value)}
                    placeholder="e.g. Evening cash settlement"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
                {repayError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
                    {repayError}
                  </div>
                )}
                <div className="flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setRepayModalCustomer(null)}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleProceedRepay}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-blue-900 text-white text-sm font-semibold"
                  >
                    Review Repayment
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-emerald-900">Customer</span>
                    <span className="font-bold text-emerald-950">{repayModalCustomer.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-emerald-900">Repayment Received ({repayMethod.toUpperCase()})</span>
                    <span className="font-bold font-mono-num text-emerald-800">
                      {formatINR(parseFloat(repayAmountStr) || 0)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-emerald-200">
                    <span className="text-emerald-900">New Remaining Udhaar</span>
                    <span className="font-bold font-mono-num text-slate-900">
                      {formatINR(
                        Math.max(
                          0,
                          roundMoney(
                            repayModalCustomer.outstandingUdhaar -
                              (parseFloat(repayAmountStr) || 0)
                          )
                        )
                      )}
                    </span>
                  </div>
                </div>
                {repayError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
                    {repayError}
                  </div>
                )}
                <div className="flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setRepayStep('form')}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmRepay}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Confirm &amp; Reduce Balance</span>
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
