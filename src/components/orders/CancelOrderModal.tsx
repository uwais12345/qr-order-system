import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import {
  DEFAULT_ORDER_CANCELLATION_REASON,
  ORDER_CANCELLATION_PRESETS,
  formatOrderDisplayId,
} from '../../domain/serveqrLogic';
import type { Order } from '../../domain/types';
import { DialogShell } from '../common/DialogShell';

interface CancelOrderModalProps {
  order: Order | null;
  actionType?: 'reject' | 'cancel';
  onClose: () => void;
  onConfirm: (order: Order, reason: string) => Promise<{ success: true } | { success: false; error: string }>;
}

export const CancelOrderModal: React.FC<CancelOrderModalProps> = ({
  order,
  actionType = 'reject',
  onClose,
  onConfirm,
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(ORDER_CANCELLATION_PRESETS[0].id);
  const [reasonText, setReasonText] = useState<string>(DEFAULT_ORDER_CANCELLATION_REASON);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!order) return;
    setSelectedPresetId(ORDER_CANCELLATION_PRESETS[0].id);
    setReasonText(DEFAULT_ORDER_CANCELLATION_REASON);
    setError(null);
  }, [order?.id]);

  const isReject = actionType === 'reject';
  const heading = isReject ? 'Reject Kitchen Ticket' : 'Cancel Order';
  const confirmLabel = isReject ? 'Reject & Notify Customer' : 'Cancel & Notify Customer';

  const handleSelectPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    setError(null);
    if (presetId === 'custom') {
      setReasonText('');
      return;
    }
    const preset = ORDER_CANCELLATION_PRESETS.find((p) => p.id === presetId);
    if (preset) {
      setReasonText(preset.customerMessage);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order || submittingRef.current) return;
    const cleaned = reasonText.trim();
    if (cleaned.length < 3) {
      setError('Please provide a clear reason (at least 3 characters) for the customer.');
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const result = await onConfirm(order, cleaned);
      if (result.success) onClose();
      else setError(result.error || 'The order could not be updated. Please try again.');
    } catch {
      setError('The order could not be updated. Please try again.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const closeUnlessSubmitting = () => { if (!submittingRef.current) onClose(); };

  return (
    <DialogShell
      open={Boolean(order)}
      onClose={closeUnlessSubmitting}
      labelledBy="cancel-order-modal-title"
      describedBy="cancel-order-modal-description"
      panelClassName="max-w-lg p-0 overflow-hidden flex flex-col max-h-[90dvh]"
    >
      {order && (
        <div className="w-full flex flex-col max-h-[90dvh]">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-full bg-red-50 text-red-600 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </span>
            <div>
              <h3 id="cancel-order-modal-title" className="font-display text-base font-bold text-[#161412]">
                {heading} · {formatOrderDisplayId(order)}
              </h3>
              <p id="cancel-order-modal-description" className="text-xs text-slate-500">
                Table {order.tableNumber} · {order.customerName || 'Walk-in Guest'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeUnlessSubmitting}
            disabled={submitting}
            aria-label="Close cancellation dialog"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto flex-1">
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-600">
            <span className="font-semibold text-[#161412]">Items in this order: </span>
            {order.items.map((item) => `${item.quantity}x ${item.name}`).join(', ')}
          </div>

          <div>
            <p className="text-xs font-semibold text-[#161412] mb-2">
              Select a reason to show the customer
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {ORDER_CANCELLATION_PRESETS.map((preset) => {
                const active = selectedPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
                    className={`text-left px-3 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'border-[#087F5B] bg-emerald-50/60 text-[#087F5B]'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700 bg-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => handleSelectPreset('custom')}
                className={`text-left px-3 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer sm:col-span-2 ${
                  selectedPresetId === 'custom'
                    ? 'border-[#087F5B] bg-emerald-50/60 text-[#087F5B]'
                    : 'border-slate-200 hover:border-slate-300 text-slate-700 bg-white'
                }`}
              >
                Write a custom message for the guest...
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="customer-cancel-reason"
              className="block text-xs font-semibold text-[#161412] mb-1.5"
            >
              Message shown to customer
            </label>
            <textarea
              id="customer-cancel-reason"
              rows={3}
              maxLength={300}
              value={reasonText}
              onChange={(e) => {
                setReasonText(e.target.value);
                setSelectedPresetId('custom');
                if (error) setError(null);
              }}
              placeholder="e.g., Sorry, Chicken Biryani just finished. Veg Biryani and Parotta are available!"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#087F5B]/30 focus:border-[#087F5B]"
            />
            <p className="text-[11px] text-slate-500 mt-1">
              Defaults to “Food Not Available / Finished” so the customer clearly understands why
              the order could not be prepared.
            </p>
            {error && <p role="alert" className="text-xs text-red-600 font-medium mt-1.5">{error}</p>}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={closeUnlessSubmitting}
              disabled={submitting}
              aria-label="Keep order"
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer transition-colors"
            >
              Keep Order
            </button>
            <button
              type="submit"
              disabled={submitting}
              aria-busy={submitting}
              className="px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl cursor-pointer transition-colors"
            >
              {submitting ? 'Updating…' : confirmLabel}
            </button>
          </div>
        </form>
        </div>
      )}
    </DialogShell>
  );
};
