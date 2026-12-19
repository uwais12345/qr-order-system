import React from 'react';
import { Download, Printer, ReceiptText, X } from 'lucide-react';
import {
  buildPrintableInvoiceHtml,
  downloadInvoiceHtml,
  type BillingInvoiceDto,
} from '../services/subscriptionInvoice';
import { formatCurrency } from '../domain/serveqrLogic';

interface SubscriptionInvoiceModalProps {
  invoice: BillingInvoiceDto | null;
  loading?: boolean;
  error?: string | null;
  onClose: () => void;
}

export const SubscriptionInvoiceModal: React.FC<SubscriptionInvoiceModalProps> = ({
  invoice,
  loading = false,
  error = null,
  onClose,
}) => {
  if (!invoice && !loading && !error) return null;

  const handlePrint = () => {
    if (!invoice || typeof window === 'undefined') return;
    const html = buildPrintableInvoiceHtml(invoice);
    const win = window.open('', '_blank', 'width=820,height=900');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus();
      win.print();
    } else {
      downloadInvoiceHtml(invoice);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="subscription-invoice-modal-title"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ReceiptText className="w-5 h-5 text-[#087F5B] shrink-0" />
            <h3
              id="subscription-invoice-modal-title"
              className="font-display text-base sm:text-lg font-bold text-[#172B4D] truncate"
            >
              {invoice ? `Invoice ${invoice.invoiceNumber}` : 'Subscription Invoice'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invoice modal"
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-5">
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2.5 text-sm text-slate-600">
              <span className="h-4 w-4 rounded-full border-2 border-[#087F5B] border-t-transparent animate-spin" />
              Loading invoice receipt...
            </div>
          ) : error ? (
            <div
              role="alert"
              className="p-4 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
            >
              {error}
            </div>
          ) : invoice ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-100">
                <div>
                  <p className="font-display font-bold text-base text-[#172B4D]">
                    {invoice.seller.name}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">{invoice.seller.email}</p>
                  {invoice.seller.gstin && (
                    <p className="text-xs font-mono text-slate-500 mt-0.5">
                      GSTIN: {invoice.seller.gstin}
                    </p>
                  )}
                </div>
                <div className="sm:text-right">
                  <span
                    className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                      invoice.status === 'SUCCEEDED'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : invoice.status === 'FAILED'
                        ? 'bg-red-50 text-red-700 border-red-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {invoice.status}
                  </span>
                  <p className="text-xs font-mono text-slate-500 mt-1.5">
                    Issued: {invoice.issuedAt.slice(0, 10)}
                  </p>
                  {invoice.paidAt && (
                    <p className="text-xs font-mono text-slate-600">
                      Paid: {invoice.paidAt.slice(0, 10)}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-1">
                  <p className="font-bold uppercase tracking-wider text-[10px] text-slate-500">
                    Billed To
                  </p>
                  <p className="font-semibold text-sm text-[#172B4D]">
                    {invoice.buyer.restaurantName} ({invoice.buyer.restaurantId})
                  </p>
                  <p className="text-slate-600">Owner: {invoice.buyer.ownerName}</p>
                  <p className="font-mono text-slate-600 break-all">{invoice.buyer.email}</p>
                  {invoice.buyer.address && (
                    <p className="text-slate-500">{invoice.buyer.address}</p>
                  )}
                </div>

                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200/80 space-y-1">
                  <p className="font-bold uppercase tracking-wider text-[10px] text-slate-500">
                    Payment Reference
                  </p>
                  <p className="font-medium text-[#172B4D]">
                    {invoice.methodSummary || invoice.paymentMethod}
                  </p>
                  {invoice.providerPaymentRef && (
                    <p className="font-mono text-slate-600 break-all">
                      Payment ID: {invoice.providerPaymentRef}
                    </p>
                  )}
                  {invoice.providerOrderRef && (
                    <p className="font-mono text-slate-500 break-all">
                      Order ID: {invoice.providerOrderRef}
                    </p>
                  )}
                  {invoice.failureReason && (
                    <p className="text-red-700 font-medium mt-1">
                      Reason: {invoice.failureReason}
                    </p>
                  )}
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                      <th className="py-2.5 px-4">Description</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoice.lineItems.map((line, i) => (
                      <tr key={i}>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-[#172B4D]">{line.description}</p>
                          {(line.periodStart || line.periodEnd) && (
                            <p className="text-xs text-slate-500 mt-0.5 font-mono">
                              Period: {line.periodStart || '—'} → {line.periodEnd || '—'}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-[#172B4D]">
                          {formatCurrency(line.amountInr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-600">
                    Total ({invoice.currency})
                  </span>
                  <span className="font-mono text-lg font-bold text-[#087F5B]">
                    {formatCurrency(invoice.amountInr)}
                  </span>
                </div>
              </div>
            </>
          ) : null}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5 flex-wrap shrink-0">
          {invoice && (
            <>
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-semibold text-[#172B4D] bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Print / Save PDF
              </button>
              <button
                type="button"
                onClick={() => downloadInvoiceHtml(invoice)}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-lg cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Download Invoice
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 min-h-[40px] text-xs font-semibold text-slate-600 hover:text-[#172B4D] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
