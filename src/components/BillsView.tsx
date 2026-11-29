import React, { useMemo, useState } from 'react';
import { FileText, Printer, Search } from 'lucide-react';
import { BillRecord, ShopState } from '../types';
import { formatDateTime, formatINR } from '../utils/format';

interface BillsViewProps {
  state: ShopState;
  selectedBillId: string | null;
  onSelectBill: (billId: string | null) => void;
}

export const BillsView: React.FC<BillsViewProps> = ({
  state,
  selectedBillId,
  onSelectBill,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredBills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.bills.filter((b) => {
      if (!q) return true;
      return (
        b.invoiceNumber.toLowerCase().includes(q) ||
        b.customerName.toLowerCase().includes(q) ||
        b.items.some((i) => i.productName.toLowerCase().includes(q))
      );
    });
  }, [state.bills, searchQuery]);

  const activeBill: BillRecord | undefined = useMemo(() => {
    if (selectedBillId) {
      return state.bills.find((b) => b.id === selectedBillId) || state.bills[0];
    }
    return state.bills[0];
  }, [state.bills, selectedBillId]);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start print:block">
      {/* Left: Bill History List */}
      <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl overflow-hidden no-print">
        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">Bill History</h2>
            <span className="text-xs text-slate-500 font-mono-num">
              {filteredBills.length} bill(s)
            </span>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search invoice # or customer..."
              className="w-full min-h-[42px] pl-10 pr-3 rounded-xl border border-slate-300 text-sm focus:border-blue-800 focus:outline-none"
            />
          </div>
        </div>

        {filteredBills.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No bills found.</div>
        ) : (
          <div className="divide-y divide-slate-100 max-h-[65vh] overflow-y-auto">
            {filteredBills.map((bill) => {
              const isSelected = activeBill?.id === bill.id;
              return (
                <button
                  key={bill.id}
                  type="button"
                  onClick={() => onSelectBill(bill.id)}
                  className={`w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 transition-colors ${
                    isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 truncate">
                        {bill.customerName}
                      </span>
                      <span className="text-xs font-mono-num text-blue-900 font-semibold">
                        {bill.invoiceNumber}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 truncate">
                      {formatDateTime(bill.date)} · {bill.items.length} item(s)
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold text-slate-900 font-mono-num">
                      {formatINR(bill.totalAmount)}
                    </div>
                    {bill.remainingCredit > 0 && (
                      <div className="text-xs text-blue-900 font-mono-num">
                        Due {formatINR(bill.remainingCredit)}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Right: Printable Invoice View */}
      <section className="lg:col-span-7 print:w-full">
        {!activeBill ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2 no-print">
            <FileText className="w-10 h-10 text-slate-300 mx-auto" />
            <div className="text-base font-semibold text-slate-800">No bill selected</div>
            <p className="text-sm text-slate-500">Record a sale to generate a printable invoice.</p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between no-print">
              <span className="text-xs sm:text-sm font-medium text-slate-500">
                Printable Bill Preview · {activeBill.invoiceNumber}
              </span>
              <button
                type="button"
                onClick={handlePrint}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-blue-900 hover:bg-blue-800 text-white text-sm font-semibold flex items-center gap-2 transition-colors"
              >
                <Printer className="w-4 h-4" />
                <span>Print Bill</span>
              </button>
            </div>

            {/* Printable Invoice Card */}
            <div className="print-only-container bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-xs space-y-6">
              {/* Shop Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-200">
                <div>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-blue-950">
                    {activeBill.shopName}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                    Retail Kirana &amp; Daily Essentials · Tax/Cash Memo
                  </p>
                </div>
                <div className="sm:text-right">
                  <div className="text-xs text-slate-500">Invoice Number</div>
                  <div className="text-base font-bold font-mono-num text-slate-900">
                    {activeBill.invoiceNumber}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    {formatDateTime(activeBill.date)}
                  </div>
                </div>
              </div>

              {/* Customer Details */}
              <div className="flex flex-wrap justify-between gap-4 text-sm">
                <div>
                  <div className="text-xs text-slate-500">Billed To</div>
                  <div className="font-bold text-slate-900 text-base">
                    {activeBill.customerName}
                  </div>
                  {activeBill.customerPhone && (
                    <div className="text-xs text-slate-600 mt-0.5">
                      Ph: {activeBill.customerPhone}
                    </div>
                  )}
                </div>
                <div className="text-left sm:text-right">
                  <div className="text-xs text-slate-500">Payment Mode</div>
                  <div className="font-semibold text-slate-900 uppercase">
                    {activeBill.paymentMethod}
                  </div>
                </div>
              </div>

              {/* Itemized Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-y border-slate-200 text-xs text-slate-500">
                      <th className="py-2.5 text-left font-semibold">Item</th>
                      <th className="py-2.5 text-right font-semibold">Qty</th>
                      <th className="py-2.5 text-right font-semibold">Unit Price</th>
                      <th className="py-2.5 text-right font-semibold">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeBill.items.map((item, idx) => (
                      <tr key={idx}>
                        <td className="py-3 font-medium text-slate-900">{item.productName}</td>
                        <td className="py-3 text-right font-mono-num text-slate-700">
                          {item.quantity} {item.unit}
                        </td>
                        <td className="py-3 text-right font-mono-num text-slate-700">
                          {formatINR(item.unitPrice)}
                        </td>
                        <td className="py-3 text-right font-mono-num font-semibold text-slate-900">
                          {formatINR(item.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals Summary */}
              <div className="border-t border-slate-200 pt-4 space-y-2 max-w-xs ml-auto text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600">Grand Total</span>
                  <span className="font-bold text-base font-mono-num text-slate-900">
                    {formatINR(activeBill.totalAmount)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Amount Paid</span>
                  <span className="font-semibold font-mono-num text-emerald-700">
                    {formatINR(activeBill.amountPaid)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-200">
                  <span className="font-semibold text-slate-800">Remaining Credit (Udhaar)</span>
                  <span
                    className={`font-bold font-mono-num ${
                      activeBill.remainingCredit > 0 ? 'text-blue-900' : 'text-emerald-700'
                    }`}
                  >
                    {formatINR(activeBill.remainingCredit)}
                  </span>
                </div>
              </div>

              <div className="pt-4 border-t border-dashed border-slate-200 text-center text-xs text-slate-500">
                Thank you for shopping at {activeBill.shopName}. Generated locally by DukaanSaathi AI.
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
