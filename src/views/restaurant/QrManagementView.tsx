import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Printer,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  buildTableQrPath,
  buildTableQrUrl,
  resolveRestaurantQrUrl,
  scopeTablesByRestaurant,
} from '../../domain/serveqrLogic';
import type { DiningTable, Restaurant, TableStatus } from '../../domain/types';
import { useServeQR } from '../../store/ServeQRStore';
import { downloadTableQrPng, QrCodeDisplay } from '../../components/QrCodeDisplay';
import { ServeQRLogo } from '../../components/ServeQRLogo';
import { StatusLabel } from '../../components/StatusText';
import { useConfirm } from '../../components/common/ConfirmDialog';
import { AdminPageHeader } from '../../components/restaurant/AdminUi';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

interface QrManagementViewProps {
  restaurant: Restaurant;
  onTestQrRoute: (path: string) => void;
  onGoToTables: () => void;
}

type QrStatusFilter = 'All' | TableStatus;

export const QrManagementView: React.FC<QrManagementViewProps> = ({
  restaurant,
  onTestQrRoute,
  onGoToTables,
}) => {
  const { state, qrPathsByTableId, scannableOrigin, regenerateTableQr } = useServeQR();
  const { confirm } = useConfirm();
  const tables = scopeTablesByRestaurant(state.tables, restaurant.id);
  const mainBranch = restaurant.branches[0];
  const origin = scannableOrigin;

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<QrStatusFilter>('All');
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [previewTable, setPreviewTable] = useState<DiningTable | null>(null);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  useBodyScrollLock(Boolean(previewTable) || mobileInspectorOpen);
  const [regenNoticeId, setRegenNoticeId] = useState<string | null>(null);

  const handleSelectTable = (tableId: string) => {
    setSelectedTableId(tableId);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileInspectorOpen(true);
    }
  };
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});

  const getPathForTable = (table: DiningTable) =>
    qrPathsByTableId[table.id] ||
    buildTableQrPath(restaurant.slug, table.tableNumber, table.branchId, table.qrVersion);

  const getUrlForTable = (table: DiningTable) =>
    qrPathsByTableId[table.id]
      ? resolveRestaurantQrUrl(origin, restaurant.slug, qrPathsByTableId[table.id])
      : buildTableQrUrl(origin, restaurant.slug, table.tableNumber, table.branchId, table.qrVersion);

  const statusCounts = useMemo(() => {
    let available = 0;
    let reserved = 0;
    let occupied = 0;
    for (const t of tables) {
      if (t.status === 'Available') available += 1;
      else if (t.status === 'Reserved') reserved += 1;
      else if (t.status === 'Occupied') occupied += 1;
    }
    return { available, reserved, occupied };
  }, [tables]);

  const filterTabs = useMemo(() => {
    const tabs: Array<{ id: QrStatusFilter; label: string; count: number }> = [
      { id: 'All', label: 'All', count: tables.length },
      { id: 'Available', label: 'Available', count: statusCounts.available },
      { id: 'Reserved', label: 'Reserved', count: statusCounts.reserved },
    ];
    if (statusCounts.occupied > 0) {
      tabs.push({ id: 'Occupied', label: 'Occupied', count: statusCounts.occupied });
    }
    return tabs;
  }, [tables.length, statusCounts]);

  const filteredTables = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tables.filter((t) => {
      if (statusFilter !== 'All' && t.status !== statusFilter) return false;
      if (!q) return true;
      const path = getPathForTable(t).toLowerCase();
      return (
        t.tableNumber.toLowerCase().includes(q) ||
        t.section.toLowerCase().includes(q) ||
        path.includes(q)
      );
    });
  }, [tables, statusFilter, query, qrPathsByTableId, restaurant.slug]);

  const selectedTable = useMemo(() => {
    if (tables.length === 0) return null;
    const explicit = selectedTableId ? tables.find((t) => t.id === selectedTableId) : null;
    if (explicit) return explicit;
    return filteredTables[0] ?? tables[0] ?? null;
  }, [tables, filteredTables, selectedTableId]);

  // Smoothly scroll the selected row into comfortable view inside the table (like SmartScrollTabs)
  useEffect(() => {
    const id = selectedTable?.id;
    const container = tableScrollRef.current;
    if (!id || !container) return;
    const row = rowRefs.current[id];
    if (!row) return;

    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    if (maxScroll <= 0) return;

    const theadHeight = container.querySelector('thead')?.getBoundingClientRect().height ?? 0;
    const containerRect = container.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const edgeMargin = Math.max(24, Math.round(rowRect.height * 0.85));

    const visibleTop = containerRect.top + theadHeight + edgeMargin;
    const visibleBottom = containerRect.bottom - edgeMargin;

    if (rowRect.top >= visibleTop && rowRect.bottom <= visibleBottom) {
      return;
    }

    const rowOffsetInContainer = rowRect.top - containerRect.top + container.scrollTop;
    const usableHeight = Math.max(0, container.clientHeight - theadHeight);
    const desiredTop =
      rowOffsetInContainer - theadHeight - usableHeight / 2 + rowRect.height / 2;
    const clampedTop = Math.max(0, Math.min(maxScroll, desiredTop));

    container.scrollTo({
      top: clampedTop,
      behavior: 'smooth',
    });
  }, [selectedTable?.id]);

  const handleCopy = (table: DiningTable, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const url = getUrlForTable(table);
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedId(table.id);
    setTimeout(() => setCopiedId((curr) => (curr === table.id ? null : curr)), 2000);
  };

  const handleDownload = async (table: DiningTable) => {
    await downloadTableQrPng({
      url: getUrlForTable(table),
      restaurantName: restaurant.name,
      branchName: mainBranch?.name ?? restaurant.city,
      tableNumber: table.tableNumber,
      darkColor: '#161412',
    });
  };

  const handleRegenerate = async (table: DiningTable) => {
    const confirmed = await confirm({
      colorScheme: 'restaurant',
      title: `Regenerate Table ${table.tableNumber} QR?`,
      description:
        'This will revoke the previous QR code and immediately close any active guest sessions on this table. Printed standees with the old QR code will stop working.',
      details: `Table ${table.tableNumber} · Current Rev ${table.qrVersion}`,
      variant: 'destructive',
      confirmLabel: 'Regenerate QR',
      cancelLabel: 'Keep Current QR',
    });
    if (!confirmed) return;
    regenerateTableQr(table.id);
    setRegenNoticeId(table.id);
    setTimeout(() => setRegenNoticeId((curr) => (curr === table.id ? null : curr)), 2200);
  };

  const handlePrintPreview = () => {
    window.print();
  };

  const branchLabel = mainBranch?.name ?? restaurant.city;

  const renderInspector = (table: DiningTable, onClose?: () => void, compact = false) => (
    <>
      {/* Inspector Header */}
      <div className="px-4 py-3 border-b border-slate-300 flex items-start justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-sm sm:text-base font-bold text-[#161412]">
              Table {table.tableNumber}
            </h3>
            <span className="text-xs font-mono font-semibold text-slate-500">
              Rev {table.qrVersion}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5 truncate">
            {table.section} · {table.capacity} seats
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <StatusLabel colorScheme="restaurant" status={table.status} badge />
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close QR inspector"
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Scroll-safe middle content */}
      <div className="flex-1 min-h-0 overflow-y-auto qr-scrollbar flex flex-col justify-between">
        {/* Table Tent Visual Preview */}
        <div
          className={`${
            compact ? 'p-3' : 'p-5 flex-1 flex items-center'
          } border-b border-slate-300 bg-slate-50/70 justify-center`}
        >
          <div
            className={`w-full ${
              compact ? 'max-w-[200px] px-3.5 py-2.5' : 'max-w-[252px] px-5 py-4.5'
            } rounded-xl border border-slate-300 bg-[#FAF7F2] text-center shadow-xs`}
          >
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-amber-900/75 truncate">
              {restaurant.name} · {branchLabel}
            </p>
            <p className="font-display text-sm font-extrabold text-[#161412] tracking-wide mt-0.5">
              TABLE {table.tableNumber}
            </p>
            <div className="mt-2.5 inline-flex p-2 bg-white rounded-xl border border-slate-300 shadow-2xs">
              <QrCodeDisplay
                value={getUrlForTable(table)}
                size={compact ? 112 : 148}
                alt={`QR code for ${restaurant.name} Table ${table.tableNumber}`}
                darkColor="#161412"
              />
            </div>
            <p className="text-[11px] text-slate-500 mt-2 font-medium">
              Scan to view menu &amp; order
            </p>
          </div>
        </div>

        {/* Endpoint & Primary Actions */}
        <div className={compact ? 'p-3 space-y-2' : 'p-3.5 space-y-2.5'}>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Bound Table Endpoint
            </p>
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-300">
              <span
                className="font-mono text-xs text-[#161412] truncate"
                title={getUrlForTable(table)}
              >
                {getPathForTable(table)}
              </span>
              <button
                type="button"
                onClick={(e) => handleCopy(table, e)}
                className="shrink-0 h-7 px-2.5 text-xs font-semibold text-[#161412] bg-white border border-slate-300 hover:bg-slate-100 rounded-md inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                {copiedId === table.id ? (
                  <>
                    <Check className="w-3 h-3 text-[#087F5B]" />
                    <span className="text-[#087F5B]">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3 text-slate-500" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {regenNoticeId === table.id && (
            <p className="text-xs font-semibold text-[#087F5B]">
              QR token regenerated (Rev {table.qrVersion})
            </p>
          )}

          <button
            type="button"
            onClick={() => {
              onClose?.();
              onTestQrRoute(getPathForTable(table));
            }}
            className="w-full h-9 bg-[#161412] hover:bg-[#0E0D0C] active:scale-[0.99] text-white text-xs font-bold rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer transition-all"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open Live Menu
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                onClose?.();
                setPreviewTable(table);
              }}
              className="h-9 bg-white border border-slate-300 hover:bg-slate-50 text-[#161412] text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Printer className="w-3.5 h-3.5 text-slate-500" />
              Print Tent
            </button>
            <button
              type="button"
              onClick={() => handleDownload(table)}
              className="h-9 bg-white border border-slate-300 hover:bg-slate-50 text-[#161412] text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              Download PNG
            </button>
          </div>
        </div>
      </div>

      {/* Inspector Footer */}
      <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-300 flex items-center justify-between text-xs shrink-0">
        <span className="text-slate-500 font-medium">Vector 300 DPI · SSL Verified</span>
        <button
          type="button"
          onClick={() => handleRegenerate(table)}
          className="inline-flex items-center gap-1.5 font-semibold text-slate-700 hover:text-red-600 cursor-pointer transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Regenerate QR
        </button>
      </div>
    </>
  );

  return (
    <div className="space-y-4 lg:space-y-3.5 lg:h-[calc(100dvh-9.5rem)] lg:flex lg:flex-col">
      <AdminPageHeader
        title="QR Code Management"
        className="shrink-0 no-print"
        subtitle={`${branchLabel} · Table-bound QR endpoints for contactless menu ordering.`}
        badge={
          tables.length > 0 ? (
            <div className="hidden sm:flex items-center gap-2.5 text-xs text-slate-600 bg-white border border-slate-300 rounded-lg px-3 h-9">
              <span>
                <strong className="font-mono text-[#161412] tabular-nums">
                  {statusCounts.available}
                </strong>{' '}
                Available
              </span>
              <span className="text-slate-300">|</span>
              <span>
                <strong className="font-mono text-[#161412] tabular-nums">
                  {statusCounts.reserved}
                </strong>{' '}
                Reserved
              </span>
              {statusCounts.occupied > 0 && (
                <>
                  <span className="text-slate-300">|</span>
                  <span>
                    <strong className="font-mono text-[#161412] tabular-nums">
                      {statusCounts.occupied}
                    </strong>{' '}
                    Occupied
                  </span>
                </>
              )}
            </div>
          ) : undefined
        }
        actions={
          <div className="flex shrink-0 flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onGoToTables}
              className="px-3.5 h-9 text-xs font-semibold text-[#161412] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap transition-colors"
            >
              Manage Tables ({tables.length})
            </button>
          </div>
        }
      />

      {tables.length === 0 ? (
        <div className="bg-white border border-slate-400/90 rounded-xl p-12 text-center shadow-xs">
          <p className="text-sm font-semibold text-[#161412]">No table QR codes generated yet</p>
          <p className="text-xs text-slate-500 mt-1">
            Add dining tables first to automatically generate scannable table QR codes.
          </p>
          <button
            type="button"
            onClick={onGoToTables}
            className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-[#087F5B] rounded-lg cursor-pointer"
          >
            Add First Table
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch lg:flex-1 lg:min-h-0 no-print">
          {/* Left Pane: Search, Filter & Scrollable Table Directory */}
          <section className="lg:col-span-7 bg-white border border-slate-500 rounded-xl overflow-hidden shadow-sm flex flex-col lg:h-full lg:min-h-0">
            {/* Search + Status Filter Toolbar */}
            <div className="p-2.5 border-b border-slate-300 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter by table, zone, or URL..."
                  aria-label="Filter QR tables by table number, section, or URL"
                  className="w-full h-9 pl-8 pr-8 text-xs sm:text-sm text-[#161412] placeholder:text-slate-400 bg-white border border-slate-300 focus:border-[#087F5B] focus:outline-none focus:ring-2 focus:ring-[#087F5B]/15 rounded-lg transition-colors"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear table filter"
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 inline-flex items-center justify-center rounded text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div
                role="tablist"
                aria-label="Filter QR codes by table status"
                className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-300 rounded-lg overflow-x-auto no-scrollbar shrink-0"
              >
                {filterTabs.map((tab) => {
                  const active = statusFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setStatusFilter(tab.id)}
                      className={`h-7 px-2.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? 'bg-white text-[#161412] shadow-2xs border border-slate-300/80'
                          : 'text-slate-600 hover:text-[#161412] border border-transparent'
                      }`}
                    >
                      {tab.label} ({tab.count})
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Desktop Table (md and above) — scrolls internally like a feed/comment panel */}
            <div
              ref={tableScrollRef}
              className="hidden md:block flex-1 min-h-0 overflow-y-auto qr-scrollbar"
            >
              <table className="w-full text-left border-collapse text-sm [&_th]:border-r [&_th]:border-slate-400 [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-slate-300 [&_td:last-child]:border-r-0">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-slate-200 border-b-2 border-slate-500/80 text-[11px] uppercase tracking-wider font-bold text-[#161412]">
                    <th className="py-2 px-4 w-[56%]">Table &amp; Zone</th>
                    <th className="py-2 px-3 w-[28%]">Status</th>
                    <th className="py-2 px-3 w-[16%] text-center">Copy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-400/80 border-b border-slate-400/80">
                  {filteredTables.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-10 px-4 text-center text-xs text-slate-500">
                        No tables match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredTables.map((table) => {
                      const isSelected = selectedTable?.id === table.id;
                      const isCopied = copiedId === table.id;

                      return (
                        <tr
                          key={table.id}
                          ref={(node) => {
                            rowRefs.current[table.id] = node;
                          }}
                          onClick={() => handleSelectTable(table.id)}
                          aria-selected={isSelected}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-[#161412] hover:bg-[#25211F] text-white shadow-[inset_4px_0_0_#087F5B]'
                              : 'hover:bg-slate-50/90'
                          }`}
                        >
                          <td className="py-2.5 px-4">
                            <p
                              className={`font-display text-sm font-bold leading-tight ${
                                isSelected ? 'text-white' : 'text-[#161412]'
                              }`}
                            >
                              Table {table.tableNumber}
                            </p>
                            <p
                              className={`text-xs mt-0.5 truncate ${
                                isSelected ? 'text-slate-300' : 'text-slate-500'
                              }`}
                            >
                              {table.section} · {table.capacity} seats
                            </p>
                          </td>
                          <td className="py-2.5 px-3">
                            <StatusLabel colorScheme="restaurant" status={table.status} badge />
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={(e) => handleCopy(table, e)}
                              aria-label={`Copy QR link for Table ${table.tableNumber}`}
                              title="Copy full QR URL"
                              className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-white/10 border-white/25 text-white hover:bg-white/20'
                                  : 'bg-white border-slate-300 hover:bg-slate-50 text-slate-600 hover:text-[#161412]'
                              }`}
                            >
                              {isCopied ? (
                                <Check
                                  className={`w-3.5 h-3.5 ${
                                    isSelected ? 'text-emerald-300' : 'text-[#087F5B]'
                                  }`}
                                />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Table List (below md) */}
            <div className="block md:hidden divide-y divide-slate-300">
              {filteredTables.length === 0 ? (
                <div className="py-8 px-4 text-center text-xs text-slate-500">
                  No tables match the current filter.
                </div>
              ) : (
                filteredTables.map((table) => {
                  const isSelected = selectedTable?.id === table.id;
                  const isCopied = copiedId === table.id;
                  return (
                    <div
                      key={table.id}
                      onClick={() => handleSelectTable(table.id)}
                      aria-selected={isSelected}
                      className={`p-3.5 grid grid-cols-[minmax(0,1fr)_5.5rem_2.25rem] items-center gap-2 cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#161412] text-white shadow-[inset_4px_0_0_#087F5B]'
                          : 'bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <span
                          title={`Table ${table.tableNumber}`}
                          className={`block min-w-0 truncate font-display text-sm font-bold ${
                            isSelected ? 'text-white' : 'text-[#161412]'
                          }`}
                        >
                          Table {table.tableNumber}
                        </span>
                        <p
                          className={`text-xs mt-0.5 truncate ${
                            isSelected ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          {table.section} · {table.capacity} seats
                        </p>
                      </div>
                      <div className="min-w-0 flex items-center justify-start">
                        <StatusLabel colorScheme="restaurant" status={table.status} badge />
                      </div>
                      <button
                        type="button"
                        onClick={(e) => handleCopy(table, e)}
                        aria-label={`Copy QR link for Table ${table.tableNumber}`}
                        className={`shrink-0 w-9 h-9 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-white/10 border-white/25 text-white hover:bg-white/20'
                            : 'bg-white border-slate-300 text-slate-600'
                        }`}
                      >
                        {isCopied ? (
                          <Check
                            className={`w-4 h-4 ${
                              isSelected ? 'text-emerald-300' : 'text-[#087F5B]'
                            }`}
                          />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Right Pane: Compact Table-Tent Preview & Inspector (Desktop lg+ only; mobile/tablet opens modal on tap) */}
          {selectedTable && (
            <aside className="hidden lg:flex lg:col-span-5 bg-white border border-slate-400/90 rounded-xl overflow-hidden shadow-sm flex-col lg:h-full lg:min-h-0">
              {renderInspector(selectedTable)}
            </aside>
          )}
        </div>
      )}

      {/* Mobile / Tablet QR Inspector Modal (centered, compact, smooth animation) */}
      <AnimatePresence>
        {mobileInspectorOpen && selectedTable && (
          <motion.div
            key="mobile-qr-inspector-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="lg:hidden fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-5 sm:p-6 no-print"
            role="dialog"
            aria-modal="true"
            aria-label={`Table ${selectedTable.tableNumber} QR Code`}
            onClick={() => setMobileInspectorOpen(false)}
          >
            <motion.div
              key={selectedTable.id}
              initial={{ opacity: 0, scale: 0.94, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 10 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-[336px] bg-white border border-slate-400 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[84dvh]"
              onClick={(e) => e.stopPropagation()}
            >
              {renderInspector(selectedTable, () => setMobileInspectorOpen(false), true)}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Printable Table-Tent Preview Modal */}
      {previewTable && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="qr-preview-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-400 rounded-2xl shadow-xl flex flex-col max-h-[90dvh] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-300 flex items-center justify-between bg-slate-50/80 no-print">
              <h3 id="qr-preview-title" className="font-display text-base font-bold text-[#161412]">
                Table {previewTable.tableNumber} QR Standee Preview
              </h3>
              <button
                type="button"
                onClick={() => setPreviewTable(null)}
                aria-label="Close QR preview"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Standee Card */}
            <div className="p-4 sm:p-6 text-center overflow-y-auto flex-1">
              <div className="border border-slate-300 rounded-xl overflow-hidden shadow-xs">
                <div className="bg-[#161412] text-white py-4 px-4">
                  <p className="font-display text-lg font-bold">{restaurant.name}</p>
                  <p className="text-xs text-emerald-300 mt-0.5">{branchLabel}</p>
                </div>
                <div className="p-4 sm:p-6 flex flex-col items-center bg-white">
                  <QrCodeDisplay
                    value={getUrlForTable(previewTable)}
                    size={190}
                    alt={`Printable QR for Table ${previewTable.tableNumber}`}
                    darkColor="#161412"
                  />
                  <p className="mt-3.5 font-display text-xl sm:text-2xl font-bold text-[#087F5B]">
                    Table {previewTable.tableNumber}
                  </p>
                  <p className="text-xs text-slate-600 mt-1">
                    Scan with your smartphone camera to view menu &amp; order directly
                  </p>
                  <div className="mt-4 pt-3 border-t border-slate-200 w-full flex justify-center">
                    <ServeQRLogo size="sm" darkColor="#161412" />
                  </div>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-300 flex items-center justify-between gap-2.5 no-print">
              <button
                type="button"
                onClick={() => handleDownload(previewTable)}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 min-h-[44px] text-xs font-semibold text-[#161412] bg-white border border-slate-300 hover:bg-slate-100 rounded-xl cursor-pointer flex-1"
              >
                <Download className="w-3.5 h-3.5" />
                Download PNG
              </button>
              <button
                type="button"
                onClick={handlePrintPreview}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs font-bold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-xl cursor-pointer flex-1 shadow-xs"
              >
                <Printer className="w-3.5 h-3.5" />
                Print QR Card
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
