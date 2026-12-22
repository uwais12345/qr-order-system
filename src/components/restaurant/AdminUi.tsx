import React from 'react';

export const ADMIN_CARD =
  'bg-white border border-slate-400/90 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.05)]';

export const ADMIN_SECTION_HEADER =
  'px-4 sm:px-5 py-3.5 border-b border-slate-300 flex items-center justify-between gap-3';

export const ADMIN_INPUT =
  'w-full h-10 px-3 text-sm text-[#161412] placeholder:text-slate-400 bg-white border border-slate-300 hover:border-slate-500 focus:border-[#087F5B] focus:outline-none focus:ring-2 focus:ring-[#087F5B]/15 rounded-lg transition-colors disabled:bg-slate-50 disabled:text-slate-600';

export const ADMIN_TEXTAREA =
  'w-full px-3 py-2 text-sm text-[#161412] placeholder:text-slate-400 bg-white border border-slate-300 hover:border-slate-500 focus:border-[#087F5B] focus:outline-none focus:ring-2 focus:ring-[#087F5B]/15 rounded-lg transition-colors disabled:bg-slate-50';

export const ADMIN_BTN_PRIMARY =
  'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] active:scale-[0.98] disabled:control-inverse-muted rounded-lg transition-all cursor-pointer whitespace-nowrap';

export const ADMIN_BTN_SECONDARY =
  'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-[#161412] bg-white border border-slate-300 hover:bg-slate-50 active:scale-[0.98] disabled:control-muted rounded-lg transition-all cursor-pointer whitespace-nowrap';

export const ADMIN_BTN_DANGER =
  'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#D9002B] hover:bg-[#B80024] active:bg-[#99001E] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF0033]/40 focus-visible:ring-offset-1 disabled:control-inverse-muted rounded-lg shadow-xs transition-all cursor-pointer whitespace-nowrap';

export const ADMIN_TABLE_HEAD =
  'bg-slate-200 border-b-2 border-slate-500/80 text-[11px] uppercase tracking-wider font-bold text-[#161412]';

/** Grid-ruled data table used across the admin portals (column dividers + bordered cells). */
export const ADMIN_TABLE =
  'w-full text-left border-collapse text-sm [&_th]:border-r [&_th]:border-slate-400 [&_th:last-child]:border-r-0 [&_td]:border-r [&_td]:border-slate-300 [&_td:last-child]:border-r-0';

export const ADMIN_TABLE_BODY = 'divide-y divide-slate-400/80';

interface AdminStatCardProps {
  label: string;
  value: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  /** Dark highlight variant used for the headline revenue metric. */
  highlight?: boolean;
  hint?: React.ReactNode;
  className?: string;
}

/** KPI tile matching the Restaurant Admin dashboard metric cards. */
export const AdminStatCard: React.FC<AdminStatCardProps> = ({
  label,
  value,
  icon: Icon,
  highlight = false,
  hint,
  className,
}) => (
  <div
    className={`rounded-xl p-4 min-w-0 border transition-all shadow-[0_1px_3px_rgba(15,23,42,0.06)] ${
      highlight
        ? 'bg-[#141414] border-[#262626] text-white'
        : 'bg-white border-slate-300/90 hover:border-slate-400 text-[#161412]'
    } ${className ?? ''}`}
  >
    <div className="flex items-center justify-between gap-2">
      <p
        className={`text-[11px] font-semibold uppercase tracking-wider leading-tight truncate ${
          highlight ? 'text-slate-300' : 'text-slate-500'
        }`}
        title={label}
      >
        {label}
      </p>
      {Icon && (
        <span
          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
            highlight ? 'bg-[#087F5B] text-white' : 'bg-slate-100 text-[#161412]'
          }`}
        >
          <Icon className="w-3.5 h-3.5" />
        </span>
      )}
    </div>
    <p
      className={`mt-2.5 font-display text-2xl font-bold tabular-nums truncate ${
        highlight ? 'text-white' : 'text-[#161412]'
      }`}
    >
      {value}
    </p>
    {hint && (
      <p className={`mt-1 text-[11px] truncate ${highlight ? 'text-slate-400' : 'text-slate-500'}`}>
        {hint}
      </p>
    )}
  </div>
);

interface AdminPageHeaderProps {
  title: string;
  subtitle?: string;
  leading?: React.ReactNode;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export const AdminPageHeader: React.FC<AdminPageHeaderProps> = ({
  title,
  subtitle,
  leading,
  badge,
  actions,
  className,
}) => (
  <div
    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className ?? ''}`}
  >
    <div className="min-w-0">
      <div className="flex min-w-0 items-center gap-2.5 flex-wrap">
        {leading}
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#161412] tracking-tight truncate">
          {title}
        </h2>
        {badge}
      </div>
      {subtitle && (
        <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">{subtitle}</p>
      )}
    </div>
    {actions && (
      <div className="flex w-full items-center gap-2 flex-wrap shrink-0 sm:w-auto">{actions}</div>
    )}
  </div>
);

interface AdminSettingsGroupProps {
  id?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  contentClassName?: string;
  children: React.ReactNode;
}

export const AdminSettingsGroup: React.FC<AdminSettingsGroupProps> = ({
  id,
  title,
  description,
  actions,
  contentClassName,
  children,
}) => (
  <section
    id={id}
    className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
  >
    <header className="flex flex-col gap-3 border-b border-slate-100 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div className="min-w-0">
        <h3 className="font-display text-sm font-semibold text-[#161412]">{title}</h3>
        {description && <p className="mt-1 text-xs leading-relaxed text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
    <div className={`p-4 sm:p-5 ${contentClassName ?? ''}`}>{children}</div>
  </section>
);

interface AdminEmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export const AdminEmptyState: React.FC<AdminEmptyStateProps> = ({
  icon,
  title,
  description,
  action,
}) => (
  <div className="py-10 px-4 text-center flex flex-col items-center gap-2">
    <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200/70 flex items-center justify-center text-slate-400">
      {icon}
    </div>
    <p className="text-sm font-semibold text-[#161412]">{title}</p>
    <p className="text-xs text-slate-500 max-w-xs leading-relaxed">{description}</p>
    {action && <div className="mt-1.5">{action}</div>}
  </div>
);
