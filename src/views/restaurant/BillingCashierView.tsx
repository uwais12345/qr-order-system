import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Printer, Receipt, X } from 'lucide-react';
import {
  calculateAuthoritativeBillTotals,
  formatBillingTableHeading,
  formatCurrency,
  formatOrderDisplayId,
  roundCurrency,
  scopeBillsByRestaurant,
  scopeOrdersByRestaurant,
  selectOrdersForBilling,
} from '../../domain/serveqrLogic';
import type { Bill, PaymentMethod, PaymentStatus, Restaurant } from '../../domain/types';
import { UncertainSettlementError, useServeQR } from '../../store/ServeQRStore';
import { StatusLabel } from '../../components/StatusText';
import { ServeQRLogo } from '../../components/ServeQRLogo';
import { AdminPageHeader } from '../../components/restaurant/AdminUi';
import { IosSelect } from '../../components/restaurant/IosSelect';

interface BillingCashierViewProps {
  restaurant: Restaurant;
}

const CASHIER_PAYMENT_METHODS: Array<{ value: PaymentMethod; label: string }> = [
  { value: 'Cash', label: 'Cash' },
  { value: 'UPI', label: 'External UPI' },
  { value: 'Card', label: 'External Card Terminal' },
];

type SettlementInput = Parameters<ReturnType<typeof useServeQR>['createBillAndRecordPayment']>[0];
const pendingSettlements = new Map<string, SettlementInput>();

function readPendingSettlement(restaurantId: string): SettlementInput | null {
  const inMemory = pendingSettlements.get(restaurantId);
  if (inMemory) return inMemory;
  try {
    const raw = sessionStorage.getItem(`buffetqr_cashier_attempt_v1:${restaurantId}`);
    if (!raw) return null;
    const value = JSON.parse(raw) as SettlementInput;
    return value.restaurantId === restaurantId && typeof value.idempotencyKey === 'string' &&
      Array.isArray(value.orderIds) && value.orderIds.length > 0 && typeof value.paidAmount === 'number'
      ? value : null;
  } catch { return null; }
}

function savePendingSettlement(restaurantId: string, attempt: SettlementInput | null) {
  if (attempt) pendingSettlements.set(restaurantId, attempt);
  else pendingSettlements.delete(restaurantId);
  try {
    const key = `buffetqr_cashier_attempt_v1:${restaurantId}`;
    if (attempt) sessionStorage.setItem(key, JSON.stringify(attempt));
    else sessionStorage.removeItem(key);
  } catch { /* The in-memory retry remains available when storage is blocked. */ }
}

export const BillingCashierView: React.FC<BillingCashierViewProps> = ({ restaurant }) => {
  const {
    state, backendMode, createBillAndRecordPayment, hasOlderOrders, loadingOlderOrders, loadOlderOrders,
    unpaidOrdersSupported, hasMoreUnpaidOrders, loadingUnpaidOrders, loadMoreUnpaidOrders,
    billingOrdersReady, registerBillingOrders,
  } = useServeQR();
  useEffect(() => registerBillingOrders(), [registerBillingOrders]);
  const billingOrdersLoading = backendMode && !billingOrdersReady;
  const billingOrdersIncomplete = billingOrdersLoading || (unpaidOrdersSupported ? hasMoreUnpaidOrders : hasOlderOrders);
  const orders = scopeOrdersByRestaurant(state.orders, restaurant.id);
  const bills = scopeBillsByRestaurant(state.bills, restaurant.id);
  const cur = restaurant.settings.currencySymbol;
  const taxRate = restaurant.settings.taxRatePercent;

  const allUnpaidOrders = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status !== 'Cancelled' &&
          o.status !== 'Awaiting Payment' &&
          o.paymentStatus !== 'Paid'
      ),
    [orders]
  );
  const [selectedBranchId, setSelectedBranchId] = useState(
    () => allUnpaidOrders[0]?.branchId ?? restaurant.branches[0]?.id ?? ''
  );
  const branchId = selectedBranchId || allUnpaidOrders[0]?.branchId || restaurant.branches[0]?.id || '';
  // Table codes can repeat across branches. Never combine their orders in one bill.
  const unpaidOrders = useMemo(
    () => allUnpaidOrders.filter((order) => order.branchId === branchId),
    [allUnpaidOrders, branchId]
  );

  const orderDisplayById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const order of orders) {
      map[order.id] = formatOrderDisplayId(order);
    }
    return map;
  }, [orders]);

  const tablesWithUnpaid = useMemo(() => {
    const map = new Map<string, typeof unpaidOrders>();
    for (const order of unpaidOrders) {
      const list = map.get(order.tableNumber) ?? [];
      list.push(order);
      map.set(order.tableNumber, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [unpaidOrders]);

  const [billingMode, setBillingMode] = useState<'individual' | 'combined'>('individual');
  const [selectedTableNumbers, setSelectedTableNumbers] = useState<string[]>(() =>
    tablesWithUnpaid[0]?.[0] ? [tablesWithUnpaid[0][0]] : []
  );
  const [selectedIndividualOrderId, setSelectedIndividualOrderId] = useState<string>(
    () => unpaidOrders[0]?.id ?? ''
  );
  const [discountPercent, setDiscountPercent] = useState<string>('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const [paymentStatusChoice, setPaymentStatusChoice] = useState<PaymentStatus>('Paid');
  const [partialAmount, setPartialAmount] = useState<string>('');
  const [activeReceipt, setActiveReceipt] = useState<Bill | null>(null);
  const [isSettling, setIsSettling] = useState<boolean>(false);
  const settlementInFlight = useRef(false);
  const [uncertainAttempt, setUncertainAttempt] = useState<SettlementInput | null>(
    () => backendMode ? readPendingSettlement(restaurant.id) : null
  );
  useEffect(() => {
    setUncertainAttempt(backendMode ? readPendingSettlement(restaurant.id) : null);
  }, [backendMode, restaurant.id]);
  useEffect(() => {
    if (!backendMode || (!uncertainAttempt && !isSettling)) return;
    const warnIfRecoveryUnavailable = (event: BeforeUnloadEvent) => {
      try {
        if (sessionStorage.getItem(`buffetqr_cashier_attempt_v1:${restaurant.id}`)) return;
      } catch { /* Storage may be blocked. */ }
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnIfRecoveryUnavailable);
    return () => window.removeEventListener('beforeunload', warnIfRecoveryUnavailable);
  }, [backendMode, uncertainAttempt, isSettling, restaurant.id]);
  const createNewSettlementKey = useCallback(
    () =>
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `cashier-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    []
  );
  const [settlementKey, setSettlementKey] = useState<string>(() => createNewSettlementKey());

  const openTableNumbers = useMemo(
    () => tablesWithUnpaid.map(([tn]) => tn),
    [tablesWithUnpaid]
  );

  const effectiveSelectedTables = useMemo(() => {
    const selectedSet = new Set(selectedTableNumbers);
    return openTableNumbers.filter((tn) => selectedSet.has(tn));
  }, [openTableNumbers, selectedTableNumbers]);

  const effectiveIndividualOrder =
    unpaidOrders.find((o) => o.id === selectedIndividualOrderId) ?? unpaidOrders[0] ?? null;

  const selectedOrdersForBill = useMemo(
    () =>
      selectOrdersForBilling(
        unpaidOrders,
        billingMode,
        effectiveSelectedTables,
        selectedIndividualOrderId
      ),
    [billingMode, effectiveSelectedTables, selectedIndividualOrderId, unpaidOrders]
  );

  const activeTableLabel =
    billingMode === 'combined'
      ? effectiveSelectedTables.join(', ')
      : selectedOrdersForBill[0]?.tableNumber ?? '';

  const handleSelectCombinedMode = () => {
    setBillingMode('combined');
    if (effectiveSelectedTables.length === 0 && openTableNumbers.length > 0) {
      setSelectedTableNumbers([openTableNumbers[0]]);
    }
  };

  const toggleTableSelection = (tableNumber: string) => {
    setSelectedTableNumbers((prev) =>
      prev.includes(tableNumber) ? prev.filter((tn) => tn !== tableNumber) : [...prev, tableNumber]
    );
  };

  const parsedDiscount = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  const calc = useMemo(
    () =>
      calculateAuthoritativeBillTotals(selectedOrdersForBill, parsedDiscount, {
        preservePersistedOrders: true,
        fallbackTaxRatePercent: taxRate,
      }),
    [parsedDiscount, selectedOrdersForBill, taxRate]
  );
  const alreadyPaidTotal = calc.alreadyPaidTotal;
  const remainingPayable = calc.remainingPayable;
  const hasReconciliationAlert = selectedOrdersForBill.some((o) => Boolean(o.hasReconciliationExcess));

  const effectivePaymentStatusChoice: PaymentStatus =
    backendMode && (paymentStatusChoice === 'Pending' || paymentStatusChoice === 'Refunded')
      ? 'Paid'
      : paymentStatusChoice;
  const partialValue = Number(partialAmount);
  const validPartialAmount = partialAmount.trim() !== '' && Number.isFinite(partialValue) &&
    partialValue > 0 && partialValue < remainingPayable && roundCurrency(partialValue) === partialValue;

  const attemptSignature = [
    restaurant.id,
    branchId,
    billingMode,
    selectedOrdersForBill.map((o) => o.id).sort().join(','),
    calc.effectiveDiscountToApply,
    effectivePaymentStatusChoice,
    effectivePaymentStatusChoice === 'Partially Paid' ? partialAmount : '',
    paymentMethod,
  ].join('|');

  const prevSignatureRef = useRef<string>(attemptSignature);
  useEffect(() => {
    if (prevSignatureRef.current !== attemptSignature) {
      prevSignatureRef.current = attemptSignature;
      setSettlementKey(createNewSettlementKey());
    }
  }, [attemptSignature, createNewSettlementKey]);

  const refreshSettlementKey = () => {
    setSettlementKey(createNewSettlementKey());
  };

  const handleRecordPayment = async (retryAttempt?: SettlementInput) => {
    if (settlementInFlight.current || (!retryAttempt && (uncertainAttempt || selectedOrdersForBill.length === 0 ||
      (billingMode === 'combined' && billingOrdersIncomplete) ||
      (effectivePaymentStatusChoice === 'Partially Paid' && !validPartialAmount)))) return;
    const paidAmount =
      effectivePaymentStatusChoice === 'Paid'
        ? remainingPayable
        : effectivePaymentStatusChoice === 'Partially Paid'
        ? partialValue
        : 0;

    const attempt: SettlementInput = retryAttempt ?? {
      restaurantId: restaurant.id,
      branchId: selectedOrdersForBill[0].branchId,
      tableNumber: activeTableLabel || selectedOrdersForBill[0].tableNumber,
      mode: billingMode,
      orderIds: [...selectedOrdersForBill].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)).map((o) => o.id),
      discountPercent: calc.effectiveDiscountToApply,
      paymentMethod,
      paidAmount,
      overridePaymentStatus: effectivePaymentStatusChoice,
      idempotencyKey: settlementKey,
    };
    settlementInFlight.current = true;
    setIsSettling(true);
    if (backendMode) savePendingSettlement(restaurant.id, attempt);
    try {
      const bill = await createBillAndRecordPayment(attempt);

      if (bill) {
        savePendingSettlement(restaurant.id, null);
        setUncertainAttempt(null);
        setActiveReceipt(bill);
        setDiscountPercent('0');
        setPartialAmount('');
        refreshSettlementKey();
      } else if (!retryAttempt) {
        savePendingSettlement(restaurant.id, null);
      }
    } catch (error) {
      if (error instanceof UncertainSettlementError) setUncertainAttempt(attempt);
      else if (backendMode) setUncertainAttempt(attempt);
    } finally {
      settlementInFlight.current = false;
      setIsSettling(false);
    }
  };

  return (
    <div className="space-y-4">
      <AdminPageHeader
        title="Billing & Cashier"
        className="shrink-0 no-print"
        subtitle="Generate individual order bills by default, or switch to Combined Table Bill to check and combine multiple tables for family or group seating."
        actions={
          <div className="grid w-full shrink-0 grid-cols-2 rounded-xl border border-slate-200 bg-slate-100 p-1 sm:flex sm:w-auto">
            <button
              type="button"
              disabled={isSettling || Boolean(uncertainAttempt)}
              onClick={() => setBillingMode('individual')}
              className={`px-3.5 h-9 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap text-center transition-all ${
                billingMode === 'individual'
                  ? 'bg-white text-[#161412] shadow-2xs'
                  : 'text-slate-600 hover:text-[#161412]'
              }`}
            >
              Individual Order Bill
            </button>
            <button
              type="button"
              disabled={isSettling || Boolean(uncertainAttempt)}
              onClick={handleSelectCombinedMode}
              className={`px-3.5 h-9 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap text-center transition-all ${
                billingMode === 'combined'
                  ? 'bg-white text-[#161412] shadow-2xs'
                  : 'text-slate-600 hover:text-[#161412]'
              }`}
            >
              Combined Table Bill
            </button>
          </div>
        }
      />

      {restaurant.branches.length > 1 && (
        <div className="flex flex-wrap items-center gap-3 no-print">
          <span className="text-sm font-semibold text-slate-700">Billing branch</span>
          <IosSelect
            ariaLabel="Billing branch"
            value={branchId}
            disabled={isSettling || Boolean(uncertainAttempt)}
            options={restaurant.branches.map((branch) => ({ value: branch.id, label: branch.name }))}
            onChange={(id) => {
              const branchOrders = allUnpaidOrders.filter((order) => order.branchId === id);
              setSelectedBranchId(id);
              setSelectedTableNumbers(branchOrders[0] ? [branchOrders[0].tableNumber] : []);
              setSelectedIndividualOrderId(branchOrders[0]?.id ?? '');
              setDiscountPercent('0');
              setPartialAmount('');
            }}
          />
        </div>
      )}

      {billingOrdersLoading ? (
        <p role="status" className="text-sm text-slate-600">Loading billing orders…</p>
      ) : billingOrdersIncomplete && (
        <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 no-print">
          Older orders may have unpaid balances. Load them before combining a table bill.
        </p>
      )}

      {uncertainAttempt && (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 no-print">
          <p>Payment confirmation was lost. Retry the same settlement before recording another payment.</p>
          <button type="button" disabled={isSettling} onClick={() => void handleRecordPayment(uncertainAttempt)}
            className="mt-2 rounded-lg bg-amber-900 px-3 py-2 font-semibold text-white disabled:opacity-60">
            {isSettling ? 'Checking payment…' : 'Retry same settlement'}
          </button>
        </div>
      )}

      {/* Main Billing Grid */}
      <fieldset disabled={isSettling || Boolean(uncertainAttempt)} className="grid min-w-0 grid-cols-1 lg:grid-cols-12 gap-5 lg:items-stretch shrink-0 no-print">
        {/* Left Selection List — matches Right Bill Breakdown height on lg+ */}
        <section className="lg:col-span-5 relative bg-white border border-slate-400/90 rounded-xl shadow-xs overflow-hidden max-h-[22rem] lg:max-h-none flex flex-col">
          <div className="lg:absolute lg:inset-0 p-4 sm:p-5 flex flex-col min-h-0">
            <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
            <div>
              <h3 className="font-display text-base font-bold text-[#161412]">
                {billingMode === 'combined'
                  ? `Open Tables (${tablesWithUnpaid.length})`
                  : `Open Individual Orders (${unpaidOrders.length})`}
              </h3>
              {billingMode === 'combined' && tablesWithUnpaid.length > 0 && (
                <p className="text-xs text-slate-500 mt-0.5">
                  Check one or more tables to combine into one bill ({effectiveSelectedTables.length} selected)
                </p>
              )}
            </div>
            {billingMode === 'combined' && tablesWithUnpaid.length > 1 && (
              <div className="flex items-center gap-2 shrink-0">
                {effectiveSelectedTables.length < openTableNumbers.length && (
                  <button
                    type="button"
                    onClick={() => setSelectedTableNumbers(openTableNumbers)}
                    className="text-xs font-semibold text-[#087F5B] hover:text-[#06674A] cursor-pointer"
                  >
                    Select All
                  </button>
                )}
                {effectiveSelectedTables.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedTableNumbers([])}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-700 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            )}
          </div>

          {unpaidOrders.length === 0 ? (
            <div className="py-12 text-center">
              <CheckCircle2 className="w-8 h-8 text-[#087F5B] mx-auto mb-2" />
              <p className="text-sm font-semibold text-[#161412]">{billingOrdersIncomplete ? 'No unpaid orders in the loaded list' : 'All bills settled'}</p>
              <p className="text-xs text-slate-500 mt-1">
                New unpaid dine-in orders will appear here automatically.
              </p>
            </div>
          ) : billingMode === 'combined' ? (
            <div className="space-y-2.5 min-h-0 overflow-y-auto pr-1 qr-scrollbar">
              {tablesWithUnpaid.map(([tableNum, tableOrders]) => {
                const selected = effectiveSelectedTables.includes(tableNum);
                const combinedRemaining = roundCurrency(
                  tableOrders.reduce(
                    (s, o) =>
                      s +
                      (o.remainingBalance ?? Math.max(0, roundCurrency(o.totalAmount - (o.paidAmount ?? 0)))),
                    0
                  )
                );
                return (
                  <label
                    key={tableNum}
                    className={`flex items-start gap-3 w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#383531] bg-[#161412] text-white shadow-[inset_4px_0_0_#087F5B]'
                        : 'border-slate-300 hover:border-slate-400 bg-white'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => toggleTableSelection(tableNum)}
                      aria-label={`Combine Table ${tableNum}`}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#087F5B] cursor-pointer shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-display font-bold ${
                            selected ? 'text-white' : 'text-[#161412]'
                          }`}
                        >
                          Table {tableNum}
                        </span>
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            selected ? 'text-emerald-300' : 'text-[#087F5B]'
                          }`}
                        >
                          {formatCurrency(combinedRemaining, cur)}
                        </span>
                      </div>
                      <p
                        className={`text-xs mt-1 ${
                          selected ? 'text-slate-300' : 'text-slate-600'
                        }`}
                      >
                        {tableOrders.length} independent order{tableOrders.length > 1 ? 's' : ''} ·{' '}
                        {tableOrders.map((o) => o.customerName || 'Guest').join(', ')}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2.5 min-h-0 overflow-y-auto pr-1 qr-scrollbar">
              {unpaidOrders.map((order) => {
                const selected = order.id === effectiveIndividualOrder?.id;
                const dueAmount =
                  order.remainingBalance ??
                  Math.max(0, roundCurrency(order.totalAmount - (order.paidAmount ?? 0)));
                const paidSoFar = Math.max(0, roundCurrency(order.totalAmount - dueAmount));
                return (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => setSelectedIndividualOrderId(order.id)}
                    className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#383531] bg-[#161412] text-white shadow-[inset_4px_0_0_#087F5B]'
                        : 'border-slate-300 hover:border-slate-400 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`font-mono font-bold text-sm ${
                          selected ? 'text-white' : 'text-[#161412]'
                        }`}
                      >
                        {formatOrderDisplayId(order)} · Table {order.tableNumber}
                      </span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          selected ? 'text-emerald-300' : 'text-[#087F5B]'
                        }`}
                      >
                        {formatCurrency(dueAmount, cur)}
                      </span>
                    </div>
                    <p
                      className={`text-xs mt-1 ${
                        selected ? 'text-slate-300' : 'text-slate-600'
                      }`}
                    >
                      {order.customerName || 'Walk-in Guest'} · {order.items.length} item
                      {order.items.length > 1 ? 's' : ''} · {order.status}
                      {paidSoFar > 0 ? ` · Paid ${formatCurrency(paidSoFar, cur)}` : ''}
                    </p>
                    {order.hasReconciliationExcess && (
                      <p className="mt-1 inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-900 text-[11px] font-semibold">
                        Excess capture requires reconciliation
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          </div>
        </section>

        {/* Right Bill Breakdown & Payment Settlement */}
        <section className="lg:col-span-7 bg-white border border-slate-400/90 rounded-xl p-4 sm:p-5 shadow-xs">
          {selectedOrdersForBill.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-500">
              {billingMode === 'combined'
                ? 'Check one or more open tables on the left to generate a combined bill.'
                : 'Select an open individual order on the left to generate a bill.'}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-300">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[#087F5B]">
                    {billingMode === 'combined'
                      ? effectiveSelectedTables.length > 1
                        ? `Combined Multi-Table Bill (${effectiveSelectedTables.length} tables)`
                        : 'Combined Table Bill'
                      : 'Individual Guest Bill'}
                  </p>
                  <h3 className="font-display text-xl font-bold text-[#161412] mt-0.5">
                    {formatBillingTableHeading(activeTableLabel)}
                  </h3>
                  <p
                    className="text-xs text-slate-500 mt-0.5 font-mono truncate"
                    title={`Orders: ${selectedOrdersForBill.map(formatOrderDisplayId).join(', ')}`}
                  >
                    Orders: {selectedOrdersForBill.map(formatOrderDisplayId).join(', ')}
                  </p>
                </div>
                <span className="text-xs text-slate-500 shrink-0">
                  Tax: {restaurant.settings.taxLabel} ({calc.taxRatePercent}%)
                </span>
              </div>

              {/* Line Items — internal scroll so Combined Bills never overflow the screen */}
              <div className="divide-y divide-slate-200 max-h-[12rem] overflow-y-auto pr-1.5 qr-scrollbar">
                {selectedOrdersForBill.map((order) => (
                  <div key={order.id} className="py-3 first:pt-0">
                    <p className="text-xs font-semibold text-slate-500 mb-2">
                      {formatOrderDisplayId(order)} · Table {order.tableNumber} ·{' '}
                      {order.customerName || 'Walk-in Guest'}
                    </p>
                    <div className="space-y-1.5">
                      {order.items.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between text-sm gap-4"
                        >
                          <span className="text-slate-700">
                            {item.quantity}× {item.name}
                          </span>
                          <span className="font-mono text-slate-800 tabular-nums">
                            {formatCurrency(item.unitPrice * item.quantity, cur)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Discount + Totals */}
              <div className="pt-4 border-t border-slate-200 space-y-2.5 text-sm">
                <div className="flex items-center justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(calc.subtotal, cur)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-4 text-slate-600">
                  <div>
                    <label htmlFor="bill-discount" className="text-sm">
                      Discount (%)
                    </label>
                    {calc.discountLocked && calc.discountLockReason && (
                      <p className="text-[11px] text-amber-700">{calc.discountLockReason}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      id="bill-discount"
                      type="number"
                      min="0"
                      max="100"
                      disabled={calc.discountLocked}
                      value={calc.discountLocked ? String(calc.discountPercent) : discountPercent}
                      onChange={(e) => setDiscountPercent(e.target.value)}
                      className="w-20 px-2.5 py-1 text-right font-mono text-sm border border-slate-300 rounded-md disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed"
                    />
                    <span className="font-mono text-xs text-slate-500 tabular-nums w-20 text-right">
                      -{formatCurrency(calc.discountAmount, cur)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-slate-600">
                  <span>
                    {restaurant.settings.taxLabel} ({calc.taxRatePercent}%)
                  </span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(calc.taxAmount, cur)}
                  </span>
                </div>

                <div className="pt-3 border-t border-slate-200 flex items-center justify-between text-base font-bold text-[#161412]">
                  <span>Bill Total</span>
                  <span className="font-mono text-lg text-[#161412] tabular-nums">
                    {formatCurrency(calc.totalAmount, cur)}
                  </span>
                </div>
                {alreadyPaidTotal > 0 && (
                  <>
                    <div className="flex items-center justify-between text-sm text-emerald-700">
                      <span>Already Paid</span>
                      <span className="font-mono tabular-nums">
                        -{formatCurrency(alreadyPaidTotal, cur)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-base font-bold text-[#161412]">
                      <span>Remaining Balance Due</span>
                      <span className="font-mono text-xl text-[#087F5B] tabular-nums">
                        {formatCurrency(remainingPayable, cur)}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {hasReconciliationAlert && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  <strong>Reconciliation Required:</strong> An excess or late gateway capture on one
                  of the selected orders is excluded from collected totals and requires manual
                  reconciliation.
                </div>
              )}

              {/* Payment Method & Status */}
              <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <span className="block text-xs font-semibold text-slate-700 mb-2">
                    Payment Method
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {CASHIER_PAYMENT_METHODS.map((m) => (
                      <button
                        key={m.value}
                        type="button"
                        onClick={() => setPaymentMethod(m.value)}
                        className={`py-2 px-3 text-xs font-semibold rounded-lg border cursor-pointer ${
                          paymentMethod === m.value
                            ? 'border-[#087F5B] bg-emerald-50 text-[#087F5B]'
                            : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="pay-status-select"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Payment Status
                    </label>
                    <IosSelect
                      id="pay-status-select"
                      ariaLabel="Payment Status"
                      value={
                        backendMode &&
                        (paymentStatusChoice === 'Pending' || paymentStatusChoice === 'Refunded')
                          ? 'Paid'
                          : paymentStatusChoice
                      }
                      onChange={(val) => {
                        setPaymentStatusChoice(val as PaymentStatus);
                        refreshSettlementKey();
                      }}
                      options={[
                        { value: 'Paid', label: 'Paid (Full Settlement)' },
                        { value: 'Partially Paid', label: 'Partially Paid' },
                        ...(!backendMode
                          ? [
                              { value: 'Pending', label: 'Pending' },
                              { value: 'Refunded', label: 'Refunded' },
                            ]
                          : []),
                      ]}
                    />
                  </div>

                  {paymentStatusChoice === 'Partially Paid' && (
                    <div>
                      <label
                        htmlFor="partial-amt"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Amount Collected ({cur})
                      </label>
                      <input
                        id="partial-amt"
                        type="number"
                        min="0.01"
                        step="0.01"
                        max={remainingPayable}
                        value={partialAmount}
                        onChange={(e) => setPartialAmount(e.target.value)}
                        placeholder="Enter amount"
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                      {!validPartialAmount && (
                        <p className="mt-1 text-xs text-amber-800">Enter an amount below the remaining balance.</p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={isSettling || (billingMode === 'combined' && billingOrdersIncomplete) ||
                  (effectivePaymentStatusChoice === 'Partially Paid' && !validPartialAmount)}
                onClick={() => void handleRecordPayment()}
                className="w-full py-3 px-4 text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] disabled:control-inverse-muted rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <Receipt className="w-4 h-4" />
                {isSettling
                  ? 'Recording Settlement...'
                  : `Record Payment & Generate Receipt (${formatCurrency(effectivePaymentStatusChoice === 'Partially Paid' ? partialValue : remainingPayable, cur)})`}
              </button>
            </div>
          )}
        </section>
      </fieldset>

      {!billingOrdersLoading && billingOrdersIncomplete && (
        <button type="button" disabled={loadingOlderOrders || loadingUnpaidOrders || isSettling}
          onClick={() => void (unpaidOrdersSupported ? loadMoreUnpaidOrders() : loadOlderOrders())}
          className="no-print rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold disabled:opacity-60">
          {loadingOlderOrders || loadingUnpaidOrders ? 'Loading orders…' : 'Load remaining unpaid orders'}
        </button>
      )}

      {/* Settled Receipts History */}
      <section className="lg:flex-1 lg:min-h-0 flex flex-col bg-white border border-slate-500 rounded-xl overflow-hidden no-print shadow-sm">
        <div className="px-5 py-3 border-b border-slate-300 flex items-center justify-between shrink-0">
          <h3 className="font-display text-base font-bold text-[#161412]">
            Recent Receipts ({bills.length})
          </h3>
          <span className="text-xs text-slate-500 font-mono">
            {bills.filter((b) => b.paymentStatus === 'Paid').length} paid
          </span>
        </div>

        {/* Desktop Receipts Table (md and above) */}
        <div className="hidden md:block max-h-[18rem] overflow-auto qr-scrollbar">
          <table className="w-full text-left border-collapse text-sm [&_th]:border-r [&_th]:border-slate-400 [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-slate-300 [&_td:last-child]:border-r-0">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-200 border-b-2 border-slate-500/80 text-[11px] uppercase tracking-wider font-bold text-[#161412]">
                <th className="py-3 px-5">Receipt #</th>
                <th className="py-3 px-4">Table</th>
                <th className="py-3 px-4">Bill Type</th>
                <th className="py-3 px-4">Orders</th>
                <th className="py-3 px-4">Method</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Total</th>
                <th className="py-3 px-5 text-right">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/80">
              {bills.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-slate-500">
                    No receipts generated yet.
                  </td>
                </tr>
              ) : (
                bills.map((bill) => (
                  <tr key={bill.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-5 font-mono text-xs font-bold text-[#161412]">
                      {bill.receiptNumber}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-semibold">
                      {bill.tableNumber}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 capitalize">{bill.mode}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">
                      {bill.orderIds.map((id) => orderDisplayById[id] ?? id).join(', ')}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">{bill.paymentMethod}</td>
                    <td className="py-3 px-4">
                      <StatusLabel colorScheme="restaurant" status={bill.paymentStatus} />
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs font-semibold tabular-nums">
                      {formatCurrency(bill.totalAmount, cur)}
                    </td>
                    <td className="py-3 px-5 text-right">
                      <button
                        type="button"
                        onClick={() => setActiveReceipt(bill)}
                        className="text-xs font-semibold text-[#087F5B] hover:text-[#06674A] cursor-pointer"
                      >
                        View Receipt
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Receipts Cards (screens below md: 320px - 767px) */}
        <div className="block md:hidden divide-y divide-slate-100 p-3 space-y-3">
          {bills.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">No receipts generated yet.</p>
          ) : (
            bills.map((bill) => (
              <div
                key={bill.id}
                className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#161412]">
                      {bill.receiptNumber}
                    </span>
                    <span className="text-[11px] font-mono text-[#087F5B] bg-emerald-50 px-2 py-0.5 rounded font-semibold">
                      {formatBillingTableHeading(bill.tableNumber)}
                    </span>
                  </div>
                  <StatusLabel colorScheme="restaurant" status={bill.paymentStatus} />
                </div>

                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span className="capitalize">{bill.mode} mode · {bill.paymentMethod}</span>
                  <span className="font-mono font-bold text-sm text-[#161412] tabular-nums">
                    {formatCurrency(bill.totalAmount, cur)}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveReceipt(bill)}
                  className="w-full min-h-[44px] py-2 px-3 text-xs font-bold text-[#087F5B] bg-white border border-[#087F5B]/30 hover:bg-emerald-50 rounded-lg cursor-pointer transition-colors text-center inline-flex items-center justify-center gap-1.5 shadow-2xs"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  View &amp; Print Receipt
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Printable Receipt Modal */}
      {activeReceipt && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="receipt-modal-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-xl flex flex-col max-h-[90dvh] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/80 no-print">
              <h3 id="receipt-modal-title" className="font-display text-base font-bold text-[#161412]">
                Payment Receipt · {activeReceipt.receiptNumber}
              </h3>
              <button
                type="button"
                onClick={() => setActiveReceipt(null)}
                aria-label="Close receipt modal"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 text-sm overflow-y-auto flex-1">
              <div className="text-center border-b border-dashed border-slate-300 pb-4">
                <p className="font-display text-lg font-bold text-[#161412]">{restaurant.name}</p>
                <p className="text-xs text-slate-500">
                  {restaurant.branches.find((branch) => branch.id === activeReceipt.branchId)?.name}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">{restaurant.address}</p>
              </div>

              <dl className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <dt className="text-slate-500">Receipt No</dt>
                  <dd className="font-mono font-semibold text-[#161412]">
                    {activeReceipt.receiptNumber}
                  </dd>
                </div>
                <div className="text-right">
                  <dt className="text-slate-500">
                    {activeReceipt.tableNumber.includes(',') ? 'Tables' : 'Table'}
                  </dt>
                  <dd className="font-mono font-semibold text-[#161412]">
                    {activeReceipt.tableNumber} ({activeReceipt.mode})
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Orders</dt>
                  <dd className="font-mono text-slate-700">
                    {activeReceipt.orderIds.map((id) => orderDisplayById[id] ?? id).join(', ')}
                  </dd>
                </div>
                <div className="text-right">
                  <dt className="text-slate-500">Payment</dt>
                  <dd className="font-semibold text-[#087F5B]">
                    {activeReceipt.paymentMethod} · {activeReceipt.paymentStatus}
                  </dd>
                </div>
              </dl>

              <div className="border-t border-b border-dashed border-slate-300 py-3 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Subtotal</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(activeReceipt.subtotal, cur)}
                  </span>
                </div>
                {activeReceipt.discountAmount > 0 && (
                  <div className="flex justify-between text-[#087F5B]">
                    <span>Discount ({activeReceipt.discountPercent}%)</span>
                    <span className="font-mono tabular-nums">
                      -{formatCurrency(activeReceipt.discountAmount, cur)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-600">
                    {restaurant.settings.taxLabel} ({activeReceipt.taxRatePercent}%)
                  </span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(activeReceipt.taxAmount, cur)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-100 text-sm font-bold text-[#161412]">
                  <span>Grand Total</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(activeReceipt.totalAmount, cur)}
                  </span>
                </div>
                <div className="flex justify-between text-xs text-slate-600">
                  <span>Amount Paid</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCurrency(activeReceipt.paidAmount, cur)}
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-center pt-1">
                <p className="text-xs text-slate-500 mb-2">Thank you for dining with us!</p>
                <ServeQRLogo size="sm" darkColor="#161412" />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-[#161412] hover:bg-[#0E0D0C] rounded-xl cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Receipt
              </button>
              <button
                type="button"
                onClick={() => setActiveReceipt(null)}
                className="px-4 py-2.5 min-h-[44px] text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
