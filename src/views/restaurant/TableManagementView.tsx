import React, { useMemo, useState } from 'react';
import { Pencil, Plus, QrCode, Trash2, Users, X } from 'lucide-react';
import {
  scopeOrdersByRestaurant,
  scopeTablesByRestaurant,
  validateTableForm,
  type ValidationErrors,
} from '../../domain/serveqrLogic';
import type { DiningTable, Restaurant, TableStatus } from '../../domain/types';
import { useServeQR } from '../../store/ServeQRStore';
import { StatusLabel } from '../../components/StatusText';
import { useConfirm } from '../../components/common/ConfirmDialog';
import { SmartScrollTabs } from '../../components/restaurant/SmartScrollTabs';
import { IosSelect } from '../../components/restaurant/IosSelect';
import { AdminPageHeader } from '../../components/restaurant/AdminUi';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

interface TableManagementViewProps {
  restaurant: Restaurant;
  onOpenQrManagement: () => void;
}

export const TableManagementView: React.FC<TableManagementViewProps> = ({
  restaurant,
  onOpenQrManagement,
}) => {
  const { state, addTable, updateTable, deleteTable } = useServeQR();
  const { confirm } = useConfirm();
  const tables = useMemo(
    () => scopeTablesByRestaurant(state.tables, restaurant.id),
    [state.tables, restaurant.id]
  );
  const orders = useMemo(
    () => scopeOrdersByRestaurant(state.orders, restaurant.id),
    [state.orders, restaurant.id]
  );

  const [sectionFilter, setSectionFilter] = useState<string>('All');
  const [modalOpen, setModalOpen] = useState(false);
  useBodyScrollLock(modalOpen);
  const [editingTable, setEditingTable] = useState<DiningTable | null>(null);
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [form, setForm] = useState({
    tableNumber: '',
    section: 'Main Hall',
    capacity: '4',
    status: 'Available' as TableStatus,
  });

  const sections = useMemo(
    () =>
      Array.from(
        new Set(['Main Hall', 'Family Section', 'Outdoor', ...tables.map((t) => t.section)])
      ),
    [tables]
  );

  const filteredTables = useMemo(
    () => (sectionFilter === 'All' ? tables : tables.filter((t) => t.section === sectionFilter)),
    [tables, sectionFilter]
  );

  const activeOrdersByTable = useMemo(() => {
    const map: Record<string, number> = {};
    for (const o of orders) {
      if (o.status !== 'Completed' && o.status !== 'Cancelled') {
        map[o.tableNumber] = (map[o.tableNumber] ?? 0) + 1;
      }
    }
    return map;
  }, [orders]);

  const statusCounts = useMemo(() => {
    let available = 0;
    let occupied = 0;
    let reserved = 0;
    for (const t of tables) {
      if (t.status === 'Available') available += 1;
      else if (t.status === 'Occupied') occupied += 1;
      else if (t.status === 'Reserved') reserved += 1;
    }
    return { available, occupied, reserved };
  }, [tables]);

  const openAdd = () => {
    const nextNum = tables.length + 1;
    setEditingTable(null);
    setErrors({});
    setForm({
      tableNumber: `T${String(nextNum).padStart(2, '0')}`,
      section: 'Main Hall',
      capacity: '4',
      status: 'Available',
    });
    setModalOpen(true);
  };

  const openEdit = (table: DiningTable) => {
    setEditingTable(table);
    setErrors({});
    setForm({
      tableNumber: table.tableNumber,
      section: table.section,
      capacity: String(table.capacity),
      status: table.status,
    });
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const capacity = Number(form.capacity);
    const v = validateTableForm(
      form.tableNumber,
      form.section,
      capacity,
      tables.map((t) => t.tableNumber),
      editingTable?.tableNumber
    );
    if (Object.keys(v).length > 0) {
      setErrors(v);
      return;
    }

    if (editingTable) {
      updateTable(editingTable.id, {
        tableNumber: form.tableNumber,
        section: form.section,
        capacity,
        status: form.status,
      });
    } else {
      addTable({
        restaurantId: restaurant.id,
        branchId: restaurant.branches[0]?.id ?? `${restaurant.id}-BR1`,
        tableNumber: form.tableNumber,
        section: form.section,
        capacity,
        status: form.status,
      });
    }
    setModalOpen(false);
  };

  return (
    <div className="space-y-4 lg:space-y-3.5 lg:max-h-[calc(100dvh-9.5rem)] lg:flex lg:flex-col">
      <AdminPageHeader
        title="Table Management"
        className="shrink-0"
        badge={
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs font-semibold text-[#087F5B] tabular-nums">
              <span className="w-1.5 h-1.5 rounded-full bg-[#087F5B]" />
              {statusCounts.available} available
            </span>
            {statusCounts.occupied > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800 tabular-nums">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                {statusCounts.occupied} occupied
              </span>
            )}
            {statusCounts.reserved > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 tabular-nums">
                {statusCounts.reserved} reserved
              </span>
            )}
          </div>
        }
        subtitle={`${tables.length} configured dining tables · Each table has a dedicated QR ordering code.`}
        actions={
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onOpenQrManagement}
              className="inline-flex items-center gap-1.5 px-3.5 h-9 text-xs font-semibold text-[#161412] bg-white border border-slate-200 hover:bg-slate-50 active:scale-[0.98] rounded-lg cursor-pointer whitespace-nowrap shadow-2xs transition-all"
            >
              <QrCode className="w-4 h-4 text-[#087F5B]" />
              View QR Codes
            </button>
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 px-3.5 h-9 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] active:scale-[0.98] rounded-lg cursor-pointer whitespace-nowrap shadow-2xs transition-all"
            >
              <Plus className="w-4 h-4" />
              Add Table
            </button>
          </div>
        }
      />

      {/* Section Filter */}
      <div className="shrink-0">
        <SmartScrollTabs
          ariaLabel="Filter tables by section"
          selectedId={sectionFilter}
          onSelect={setSectionFilter}
          items={['All', ...sections].map((sec) => ({
            id: sec,
            label: sec,
            count:
              sec === 'All'
                ? tables.length
                : tables.filter((t) => t.section === sec).length,
          }))}
        />
      </div>

      {/* Table Directory (Desktop: md and above) */}
      <div className="hidden md:flex md:flex-col lg:min-h-0 bg-white border border-slate-500 rounded-xl overflow-hidden shadow-sm">
        <div className="min-h-0 overflow-auto qr-scrollbar">
          <table className="w-full table-fixed text-left border-collapse text-sm [&_th]:border-r [&_th]:border-slate-400 [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-slate-300 [&_td:last-child]:border-r-0">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-200 border-b-2 border-slate-500/80 text-[11px] uppercase tracking-wider font-bold text-[#161412]">
                <th className="py-3 px-5 w-[13%]">Table</th>
                <th className="py-3 px-4 w-[21%]">Section</th>
                <th className="py-3 px-4 w-[11%] text-right">Seats</th>
                <th className="py-3 px-4 w-[14%] text-right">Active Orders</th>
                <th className="py-3 px-4 w-[24%]">Status</th>
                <th className="py-3 px-5 w-[17%] text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-400/80">
              {filteredTables.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-slate-500">
                    No dining tables configured in this section.
                  </td>
                </tr>
              ) : (
                filteredTables.map((table) => {
                  const activeOrdersCount = activeOrdersByTable[table.tableNumber] ?? 0;
                  return (
                    <tr key={table.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-5">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-slate-100 border border-slate-200 font-mono text-xs font-bold text-[#161412]">
                          {table.tableNumber}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-700">{table.section}</td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                        <span className="inline-flex items-center justify-end gap-1">
                          <Users className="w-3.5 h-3.5 text-slate-400" />
                          {table.capacity}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                        <span
                          className={
                            activeOrdersCount > 0
                              ? 'px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 font-bold text-amber-800'
                              : 'text-slate-400'
                          }
                        >
                          {activeOrdersCount}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <StatusLabel colorScheme="restaurant" status={table.status} badge />
                          <IosSelect
                            size="xs"
                            ariaLabel={`Change status for table ${table.tableNumber}`}
                            value={table.status}
                            onChange={(val) =>
                              updateTable(table.id, { status: val as TableStatus })
                            }
                            className="!w-28"
                            options={[
                              { value: 'Available', label: 'Available' },
                              { value: 'Occupied', label: 'Occupied' },
                              { value: 'Reserved', label: 'Reserved' },
                            ]}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2 text-xs font-semibold">
                          <button
                            type="button"
                            onClick={() => openEdit(table)}
                            aria-label={`Edit table ${table.tableNumber}`}
                            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const confirmed = await confirm({
                                colorScheme: 'restaurant',
                                title: 'Delete Dining Table?',
                                description: `Are you sure you want to permanently delete Table ${table.tableNumber}? Associated QR codes for this table will be invalidated.`,
                                details: `${table.section} · ${table.capacity} Seats`,
                                variant: 'destructive',
                                confirmLabel: 'Delete Table',
                                cancelLabel: 'Keep Table',
                              });
                              if (confirmed) {
                                deleteTable(table.id);
                              }
                            }}
                            aria-label={`Delete table ${table.tableNumber}`}
                            className="inline-flex items-center justify-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-[#FF0033] hover:bg-[#D9002B] active:bg-[#B80024] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF0033]/40 focus-visible:ring-offset-1 rounded-lg shadow-xs cursor-pointer transition-all"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Table Cards (screens below md: 320px - 767px) */}
      <div className="block md:hidden space-y-3">
        {filteredTables.length === 0 ? (
          <div className="bg-white border border-slate-400/90 rounded-xl p-8 text-center text-sm text-slate-500">
            No dining tables configured in this section.
          </div>
        ) : (
          filteredTables.map((table) => {
            const activeOrdersCount = activeOrdersByTable[table.tableNumber] ?? 0;
            return (
              <article
                key={table.id}
                className="bg-white border border-slate-500 rounded-xl p-4 space-y-3 shadow-sm"
              >
                <div className="flex items-center justify-between border-b border-slate-300 pb-2.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-base font-bold text-[#161412]">
                      Table {table.tableNumber}
                    </span>
                    <span className="text-[11px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">
                      {table.section}
                    </span>
                  </div>
                  <StatusLabel colorScheme="restaurant" status={table.status} />
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                  <div className="bg-slate-50 p-2.5 rounded-lg">
                    <span className="text-slate-400 block text-[11px]">Capacity</span>
                    <span className="font-bold font-mono text-[#161412] text-sm">
                      {table.capacity} Seats
                    </span>
                  </div>
                  <div className="bg-slate-50 p-2.5 rounded-lg">
                    <span className="text-slate-400 block text-[11px]">Active Orders</span>
                    <span
                      className={`font-bold font-mono text-sm ${
                        activeOrdersCount > 0 ? 'text-[#087F5B]' : 'text-slate-600'
                      }`}
                    >
                      {activeOrdersCount} {activeOrdersCount === 1 ? 'Order' : 'Orders'}
                    </span>
                  </div>
                </div>

                {/* Status selector and actions */}
                <div className="pt-1 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor={`tbl-status-${table.id}`} className="text-xs font-semibold text-slate-700">
                      Change Status:
                    </label>
                    <IosSelect
                      id={`tbl-status-${table.id}`}
                      size="sm"
                      ariaLabel={`Change status for table ${table.tableNumber}`}
                      value={table.status}
                      onChange={(val) =>
                        updateTable(table.id, { status: val as TableStatus })
                      }
                      className="!w-36"
                      options={[
                        { value: 'Available', label: 'Available' },
                        { value: 'Occupied', label: 'Occupied' },
                        { value: 'Reserved', label: 'Reserved' },
                      ]}
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openEdit(table)}
                      className="flex-1 min-h-[42px] px-3 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5 text-slate-600" />
                      Edit Table
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const confirmed = await confirm({
                          colorScheme: 'restaurant',
                          title: 'Delete Dining Table?',
                          description: `Are you sure you want to permanently delete Table ${table.tableNumber}? Associated QR codes for this table will be invalidated.`,
                          details: `${table.section} · ${table.capacity} Seats`,
                          variant: 'destructive',
                          confirmLabel: 'Delete Table',
                          cancelLabel: 'Keep Table',
                        });
                        if (confirmed) {
                          deleteTable(table.id);
                        }
                      }}
                      className="min-h-[42px] px-3.5 py-2 text-xs font-semibold text-white bg-[#FF0033] hover:bg-[#D9002B] active:bg-[#B80024] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF0033]/40 focus-visible:ring-offset-1 rounded-lg shadow-xs inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* Add/Edit Table Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="table-modal-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-400 rounded-2xl shadow-xl overflow-hidden max-h-[90dvh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-300 flex items-center justify-between bg-slate-50/70">
              <h3 id="table-modal-title" className="font-display text-base font-bold text-[#161412]">
                {editingTable ? `Edit Table ${editingTable.tableNumber}` : 'Add Dining Table'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close table modal"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
              <div>
                <label htmlFor="tbl-num" className="block text-xs font-semibold text-slate-700 mb-1">
                  Table Number *
                </label>
                <input
                  id="tbl-num"
                  type="text"
                  value={form.tableNumber}
                  onChange={(e) => setForm({ ...form, tableNumber: e.target.value.toUpperCase() })}
                  placeholder="T06"
                  className={`w-full px-3 py-2.5 text-sm font-mono border rounded-xl min-h-[44px] ${
                    errors.tableNumber ? 'border-red-400' : 'border-slate-300'
                  }`}
                />
                {errors.tableNumber && (
                  <p className="text-xs text-red-600 mt-1">{errors.tableNumber}</p>
                )}
              </div>

              <div>
                <label htmlFor="tbl-sec" className="block text-xs font-semibold text-slate-700 mb-1">
                  Dining Section *
                </label>
                <input
                  id="tbl-sec"
                  type="text"
                  list="section-suggestions"
                  value={form.section}
                  onChange={(e) => setForm({ ...form, section: e.target.value })}
                  placeholder="Main Hall"
                  className={`w-full px-3 py-2.5 text-sm border rounded-xl min-h-[44px] ${
                    errors.section ? 'border-red-400' : 'border-slate-300'
                  }`}
                />
                <datalist id="section-suggestions">
                  <option value="Main Hall" />
                  <option value="Family Section" />
                  <option value="Outdoor" />
                  <option value="Terrace Lounge" />
                  <option value="Private Dining" />
                </datalist>
                {errors.section && <p className="text-xs text-red-600 mt-1">{errors.section}</p>}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="tbl-cap" className="block text-xs font-semibold text-slate-700 mb-1">
                    Seating Capacity *
                  </label>
                  <input
                    id="tbl-cap"
                    type="number"
                    min="1"
                    max="24"
                    value={form.capacity}
                    onChange={(e) => setForm({ ...form, capacity: e.target.value })}
                    className={`w-full px-3 py-2.5 text-sm font-mono border rounded-xl min-h-[44px] ${
                      errors.capacity ? 'border-red-400' : 'border-slate-300'
                    }`}
                  />
                </div>
                <div>
                  <label htmlFor="tbl-status" className="block text-xs font-semibold text-slate-700 mb-1">
                    Initial Status
                  </label>
                  <IosSelect
                    id="tbl-status"
                    ariaLabel="Initial Status"
                    value={form.status}
                    onChange={(val) => setForm({ ...form, status: val as TableStatus })}
                    options={[
                      { value: 'Available', label: 'Available' },
                      { value: 'Occupied', label: 'Occupied' },
                      { value: 'Reserved', label: 'Reserved' },
                    ]}
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-300 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 text-xs font-bold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-xl cursor-pointer min-h-[44px] shadow-xs"
                >
                  {editingTable ? 'Save Table' : 'Create Table'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
