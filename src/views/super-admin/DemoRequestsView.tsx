import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, Inbox, Mail, RefreshCw, Search, X, XCircle } from 'lucide-react';
import {
  isBackendApiEnabled,
  serveqrApi,
  type ActivationDispatchDto,
  type DemoRequestDto,
  type DemoRequestListDto,
  type DemoRequestStatus,
} from '../../services/apiClient';
import { DialogShell } from '../../components/common/DialogShell';
import {
  ADMIN_BTN_SECONDARY,
  ADMIN_INPUT,
  ADMIN_TABLE,
  ADMIN_TABLE_BODY,
  ADMIN_TABLE_HEAD,
  AdminEmptyState,
  AdminPageHeader,
} from '../../components/restaurant/AdminUi';

type StatusFilter = DemoRequestStatus | 'ALL';

const STATUS_TABS: Array<{ key: StatusFilter; label: string }> = [
  { key: 'PENDING', label: 'Pending' },
  { key: 'APPROVED', label: 'Approved' },
  { key: 'REJECTED', label: 'Rejected' },
  { key: 'ALL', label: 'All' },
];

const STATUS_TONE: Record<DemoRequestStatus, string> = {
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
  APPROVED: 'bg-emerald-50 text-[#087F5B] border-emerald-200',
  REJECTED: 'bg-red-50 text-red-700 border-red-200',
};

const PAGE_SIZE = 20;

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

function suggestSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/[\s-]+/g, '-')
    .slice(0, 60)
    .replace(/-+$/g, '');
}

const StatusBadge: React.FC<{ status: DemoRequestStatus }> = ({ status }) => (
  <span
    className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[11px] font-semibold ${STATUS_TONE[status]}`}
  >
    {status.charAt(0) + status.slice(1).toLowerCase()}
  </span>
);

export const DemoRequestsView: React.FC = () => {
  const backendMode = isBackendApiEnabled();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('PENDING');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<DemoRequestListDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Debounce search input
  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const load = useCallback(async () => {
    if (!backendMode) return;
    setLoading(true);
    setError(null);
    try {
      const result = await serveqrApi.saas.listDemoRequests({
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        search: search || undefined,
        page,
        pageSize: PAGE_SIZE,
      });
      setData(result);
    } catch (err) {
      setError(errorMessage(err, 'Unable to load demo requests.'));
    } finally {
      setLoading(false);
    }
  }, [backendMode, page, search, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Demo Requests"
        subtitle="Review demo bookings from the website. Approving one creates the restaurant workspace, starts the free trial and emails the owner an activation link."
        actions={
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading || !backendMode}
            className={ADMIN_BTN_SECONDARY}
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#087F5B] ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {!backendMode && (
        <div className="px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
          Demo requests need the backend API. Set <code>VITE_API_BASE_URL</code> to manage them.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 flex items-center justify-between gap-3 text-xs text-red-800"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span className="font-medium">{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="p-1 text-red-600 hover:text-red-900 cursor-pointer rounded shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Filter demo requests by status"
          className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto max-w-full"
        >
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.key;
            const count = data?.counts?.[tab.key];
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setStatusFilter(tab.key);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  active ? 'bg-white text-[#161412] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
                {typeof count === 'number' && (
                  <span className="ml-1.5 text-[10px] font-bold text-slate-500">{count}</span>
                )}
              </button>
            );
          })}
        </div>
        <label className="relative w-full md:w-72">
          <span className="sr-only">Search demo requests</span>
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Business, owner, email, phone or ref…"
            className={`${ADMIN_INPUT} pl-9`}
          />
        </label>
      </div>

      <div className="bg-white border border-slate-400/90 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.05)] overflow-hidden">
        {loading && !data ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading demo requests…</div>
        ) : !data || data.items.length === 0 ? (
          <AdminEmptyState
            icon={<Inbox className="w-5 h-5" />}
            title="No demo requests found"
            description="New bookings from the website will appear here."
          />
        ) : (
          <>
            {/* Desktop table (md and above) */}
            <div className="hidden md:block overflow-x-auto">
              <table className={ADMIN_TABLE}>
                <thead>
                  <tr className={ADMIN_TABLE_HEAD}>
                    <th className="px-4 py-3">Business</th>
                    <th className="px-4 py-3">Owner</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Branches</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 hidden lg:table-cell">Received</th>
                  </tr>
                </thead>
                <tbody className={ADMIN_TABLE_BODY}>
                  {data.items.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => setSelectedId(item.id)}
                      className="hover:bg-slate-50/70 transition-colors cursor-pointer"
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedId(item.id);
                          }}
                          className="text-left font-semibold text-[#161412] hover:underline cursor-pointer"
                        >
                          {item.businessName}
                        </button>
                        <div className="text-[11px] text-slate-500 font-mono">{item.referenceCode}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-slate-800">{item.ownerName}</div>
                        <div className="text-[11px] text-slate-500 break-all">{item.email}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{item.restaurantType}</td>
                      <td className="px-4 py-3 text-slate-600 tabular-nums">{item.branchCount}</td>
                      <td className="px-4 py-3">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="px-4 py-3 hidden lg:table-cell text-xs text-slate-500">
                        {formatDateTime(item.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile cards (below md) */}
            <ul className="md:hidden divide-y divide-slate-300">
              {data.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className="w-full text-left p-4 space-y-2 hover:bg-slate-50/70 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#161412] truncate">{item.businessName}</p>
                        <p className="text-[11px] text-slate-500 font-mono">{item.referenceCode}</p>
                      </div>
                      <StatusBadge status={item.status} />
                    </div>
                    <div className="text-xs text-slate-600 min-w-0">
                      <span className="font-medium text-slate-800">{item.ownerName}</span>
                      <span className="block text-[11px] text-slate-500 break-all">{item.email}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                      <span>{item.restaurantType}</span>
                      <span>{item.branchCount} branch{item.branchCount === 1 ? '' : 'es'}</span>
                      <span>{formatDateTime(item.createdAt)}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {data && data.total > data.pageSize && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center justify-between px-4 py-3 border-t border-slate-300 text-xs text-slate-600">
            <span>
              Page {data.page} of {totalPages} · {data.total} requests
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className={ADMIN_BTN_SECONDARY}
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => p + 1)}
                className={ADMIN_BTN_SECONDARY}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      <DemoRequestDetailDialog
        demoRequestId={selectedId}
        onClose={() => setSelectedId(null)}
        onChanged={() => void load()}
      />
    </div>
  );
};

type ActionMode = 'none' | 'approve' | 'reject';

const inputClass = ADMIN_INPUT;

const DemoRequestDetailDialog: React.FC<{
  demoRequestId: string | null;
  onClose: () => void;
  onChanged: () => void;
}> = ({ demoRequestId, onClose, onChanged }) => {
  const [detail, setDetail] = useState<DemoRequestDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [mode, setMode] = useState<ActionMode>('none');
  const [restaurantName, setRestaurantName] = useState('');
  const [slug, setSlug] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [notifyCustomer, setNotifyCustomer] = useState(true);
  const [activation, setActivation] = useState<ActivationDispatchDto | null>(null);

  useEffect(() => {
    setDetail(null);
    setError(null);
    setNotice(null);
    setMode('none');
    setActivation(null);
    if (!demoRequestId) return;
    let active = true;
    setLoading(true);
    serveqrApi.saas
      .getDemoRequest(demoRequestId)
      .then((d) => {
        if (!active) return;
        setDetail(d);
        setNotes(d.internalNotes ?? '');
        setRestaurantName(d.businessName);
        setSlug(suggestSlug(d.businessName));
      })
      .catch((err) => active && setError(errorMessage(err, 'Unable to load demo request.')))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [demoRequestId]);

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err, 'The action failed. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const describeEmail = (dispatch: ActivationDispatchDto) =>
    dispatch.emailStatus === 'SENT'
      ? 'Activation email sent to the owner.'
      : dispatch.emailStatus === 'DUPLICATE'
      ? 'An activation email was already sent recently.'
      : dispatch.emailStatus === 'SKIPPED'
      ? 'Email delivery is not configured, so no email was sent. Share the activation link below with the owner.'
      : 'The activation email could not be sent. Share the link below or try resending.';

  const handleSaveNotes = () =>
    run(async () => {
      if (!detail) return;
      const updated = await serveqrApi.saas.updateDemoRequestNotes(detail.id, notes);
      setDetail(updated);
      setNotice('Notes saved.');
    });

  const handleApprove = () =>
    run(async () => {
      if (!detail) return;
      const result = await serveqrApi.saas.approveDemoRequest(detail.id, {
        restaurantName: restaurantName.trim() || undefined,
        slug: slug.trim() || undefined,
        internalNotes: notes.trim() || undefined,
      });
      setDetail(result.demoRequest);
      setActivation(result.activation);
      setMode('none');
      setNotice(
        `Approved. ${result.restaurant.name} (${result.restaurant.publicId}) is on a ${result.trial.days}-day free trial. ${describeEmail(result.activation)}`
      );
      onChanged();
    });

  const handleReject = () =>
    run(async () => {
      if (!detail) return;
      const updated = await serveqrApi.saas.rejectDemoRequest(detail.id, {
        reason: rejectReason.trim() || undefined,
        notifyCustomer,
        internalNotes: notes.trim() || undefined,
      });
      setDetail(updated);
      setMode('none');
      setNotice(notifyCustomer ? 'Request rejected and the customer was notified.' : 'Request rejected.');
      onChanged();
    });

  const handleResend = () =>
    run(async () => {
      if (!detail) return;
      const dispatch = await serveqrApi.saas.resendActivation(detail.id);
      setActivation(dispatch);
      setNotice(describeEmail(dispatch));
      const refreshed = await serveqrApi.saas.getDemoRequest(detail.id);
      setDetail(refreshed);
    });

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Activation link copied.');
    } catch {
      setNotice('Copy failed. Select the link and copy it manually.');
    }
  };

  const slugValid = !slug || /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);

  return (
    <DialogShell
      open={Boolean(demoRequestId)}
      onClose={onClose}
      canClose={!busy}
      closeOnBackdrop
      labelledBy="demo-request-title"
      panelClassName="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-xl shadow-xl"
    >
      <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
        <div className="min-w-0">
          <h3 id="demo-request-title" className="font-display text-lg font-bold text-[#161412] truncate">
            {detail?.businessName ?? 'Demo request'}
          </h3>
          {detail && (
            <div className="flex items-center gap-2 mt-1">
              <span className="text-[11px] text-slate-500 font-mono">{detail.referenceCode}</span>
              <StatusBadge status={detail.status} />
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="Close"
          className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer disabled:control-muted"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-5 py-4 space-y-5">
        {loading && <p className="text-sm text-slate-500">Loading…</p>}

        {error && (
          <div role="alert" className="px-3 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            {error}
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="px-3 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900"
          >
            {notice}
          </div>
        )}

        {activation?.activationUrl && (
          <div className="px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1.5">
            <div className="font-semibold text-slate-700">
              Activation link (expires {formatDateTime(activation.expiresAt)})
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 min-w-0 break-all text-[11px] text-slate-700">{activation.activationUrl}</code>
              <button
                type="button"
                onClick={() => void copyLink(activation.activationUrl!)}
                aria-label="Copy activation link"
                className="p-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {detail && (
          <>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
              {[
                ['Owner', detail.ownerName],
                ['Email', detail.email],
                ['Phone', detail.phone],
                ['Restaurant type', detail.restaurantType],
                ['Branches', String(detail.branchCount)],
                ['Received', formatDateTime(detail.createdAt)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-[11px] uppercase tracking-wide text-slate-500 font-semibold">{label}</dt>
                  <dd className="text-slate-800 break-words">{value}</dd>
                </div>
              ))}
            </dl>

            {detail.requirements && (
              <div>
                <div className="text-[11px] uppercase tracking-wide text-slate-500 font-semibold mb-1">
                  Requirements
                </div>
                <p className="text-sm text-slate-700 whitespace-pre-wrap bg-slate-50 rounded-lg p-3 border border-slate-100">
                  {detail.requirements}
                </p>
              </div>
            )}

            {detail.status !== 'PENDING' && (
              <div className="text-xs text-slate-600 bg-slate-50 rounded-lg p-3 border border-slate-100 space-y-1">
                <div>
                  {detail.status === 'APPROVED' ? 'Approved' : 'Rejected'} {formatDateTime(detail.reviewedAt)}
                  {detail.reviewedBy ? ` by ${detail.reviewedBy.displayName}` : ''}
                </div>
                {detail.decisionReason && <div>Reason: {detail.decisionReason}</div>}
                {detail.restaurant && (
                  <div>
                    Workspace: <span className="font-semibold">{detail.restaurant.name}</span> (
                    {detail.restaurant.publicId}) ·{' '}
                    {detail.restaurant.activated ? 'Owner account activated' : 'Awaiting owner activation'}
                  </div>
                )}
              </div>
            )}

            <div>
              <label
                htmlFor="demo-notes"
                className="block text-[11px] uppercase tracking-wide text-slate-500 font-semibold mb-1"
              >
                Internal notes
              </label>
              <textarea
                id="demo-notes"
                rows={3}
                maxLength={4000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className={inputClass}
                placeholder="Visible to super admins only"
              />
              <div className="flex justify-end mt-1.5">
                <button
                  type="button"
                  onClick={() => void handleSaveNotes()}
                  disabled={busy || notes === (detail.internalNotes ?? '')}
                  className="px-3 py-1.5 rounded-md border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:control-muted cursor-pointer"
                >
                  Save notes
                </button>
              </div>
            </div>

            {detail.emails.length > 0 && (
              <div>
                <div className="text-[11px] uppercase tracking-wide text-slate-500 font-semibold mb-1">
                  Emails
                </div>
                <ul className="text-xs text-slate-600 divide-y divide-slate-100 border border-slate-100 rounded-lg">
                  {detail.emails.map((em) => (
                    <li key={em.id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span className="flex items-center gap-1.5 min-w-0">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{em.type.replace(/_/g, ' ').toLowerCase()}</span>
                      </span>
                      <span className="shrink-0">
                        {em.status.toLowerCase()} · {formatDateTime(em.sentAt ?? em.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {detail.status === 'PENDING' && mode === 'approve' && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-4 space-y-3">
                <p className="text-xs text-slate-700">
                  Creates the restaurant workspace and owner account, starts the free trial and emails an activation
                  link to <span className="font-semibold">{detail.email}</span>.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block text-xs font-semibold text-slate-600">
                    Restaurant name
                    <input
                      className={`${inputClass} mt-1`}
                      value={restaurantName}
                      maxLength={120}
                      onChange={(e) => setRestaurantName(e.target.value)}
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-600">
                    Menu URL slug
                    <input
                      className={`${inputClass} mt-1 font-mono`}
                      value={slug}
                      maxLength={60}
                      onChange={(e) => setSlug(e.target.value.toLowerCase())}
                      aria-invalid={!slugValid}
                    />
                    {!slugValid && (
                      <span className="block mt-1 font-normal text-red-700">
                        Use lowercase letters, numbers and single hyphens.
                      </span>
                    )}
                  </label>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setMode('none')}
                    disabled={busy}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer disabled:control-muted"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleApprove()}
                    disabled={busy || !slugValid || restaurantName.trim().length < 2}
                    className="px-3 py-2 rounded-lg bg-[#087F5B] text-white text-xs font-semibold hover:bg-[#06674A] cursor-pointer disabled:control-inverse-muted"
                  >
                    {busy ? 'Approving…' : 'Approve & start trial'}
                  </button>
                </div>
              </div>
            )}

            {detail.status === 'PENDING' && mode === 'reject' && (
              <div className="rounded-lg border border-red-200 bg-red-50/50 p-4 space-y-3">
                <label className="block text-xs font-semibold text-slate-600">
                  Reason (optional, included in the customer email)
                  <textarea
                    className={`${inputClass} mt-1`}
                    rows={2}
                    maxLength={1000}
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                  />
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={notifyCustomer}
                    onChange={(e) => setNotifyCustomer(e.target.checked)}
                  />
                  Email the customer about this decision
                </label>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setMode('none')}
                    disabled={busy}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer disabled:control-muted"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReject()}
                    disabled={busy}
                    className="px-3 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 cursor-pointer disabled:control-inverse-muted"
                  >
                    {busy ? 'Rejecting…' : 'Reject request'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {detail && (
        <div className="flex flex-wrap justify-end gap-2 px-5 py-4 border-t border-slate-100">
          {detail.status === 'PENDING' && mode === 'none' && (
            <>
              <button
                type="button"
                onClick={() => setMode('reject')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 bg-white text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                Reject
              </button>
              <button
                type="button"
                onClick={() => setMode('approve')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#087F5B] text-white text-xs font-semibold hover:bg-[#06674A] cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Approve
              </button>
            </>
          )}
          {detail.status === 'APPROVED' && detail.restaurant && !detail.restaurant.activated && (
            <button
              type="button"
              onClick={() => void handleResend()}
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:control-muted"
            >
              <Mail className="w-3.5 h-3.5" />
              {busy ? 'Sending…' : 'Resend activation email'}
            </button>
          )}
        </div>
      )}
    </DialogShell>
  );
};

export default DemoRequestsView;
