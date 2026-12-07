import React from 'react';

export const ADMIN_CARD =
  'bg-white border border-slate-400/90 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.05)]';

export const ADMIN_SECTION_HEADER =
  'px-4 sm:px-5 py-3.5 border-b border-slate-300 flex items-center justify-between gap-3';

export const ADMIN_INPUT =
  'w-full h-10 px-3 text-sm text-[#172B4D] placeholder:text-slate-400 bg-white border border-slate-300 focus:border-[#087F5B] focus:outline-none focus:ring-2 focus:ring-[#087F5B]/15 rounded-lg transition-colors disabled:bg-slate-50 disabled:text-slate-400';

export const ADMIN_TEXTAREA =
  'w-full px-3 py-2 text-sm text-[#172B4D] placeholder:text-slate-400 bg-white border border-slate-300 focus:border-[#087F5B] focus:outline-none focus:ring-2 focus:ring-[#087F5B]/15 rounded-lg transition-colors disabled:bg-slate-50';

export const ADMIN_BTN_PRIMARY =
  'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] active:scale-[0.98] disabled:opacity-50 rounded-lg transition-all cursor-pointer whitespace-nowrap';

export const ADMIN_BTN_SECONDARY =
  'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-[#172B4D] bg-white border border-slate-300 hover:bg-slate-50 active:scale-[0.98] disabled:opacity-50 rounded-lg transition-all cursor-pointer whitespace-nowrap';

export const ADMIN_BTN_DANGER =
  'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#FF0033] hover:bg-[#D9002B] active:bg-[#B80024] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF0033]/40 focus-visible:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg shadow-xs transition-all cursor-pointer whitespace-nowrap';

export const ADMIN_TABLE_HEAD =
  'bg-slate-200 border-b-2 border-slate-500/80 text-[11px] uppercase tracking-wider font-bold text-[#172B4D]';

interface AdminPageHeaderProps {
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}

export const AdminPageHeader: React.FC<AdminPageHeaderProps> = ({
  title,
  subtitle,
  badge,
  actions,
}) => (
  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
    <div className="min-w-0">
      <div className="flex items-center gap-2.5 flex-wrap">
        <h2 className="font-display text-xl sm:text-2xl font-bold text-[#172B4D] tracking-tight truncate">
          {title}
        </h2>
        {badge}
      </div>
      {subtitle && (
        <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">{subtitle}</p>
      )}
    </div>
    {actions && <div className="flex items-center gap-2 flex-wrap shrink-0">{actions}</div>}
  </div>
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
    <p className="text-sm font-semibold text-[#172B4D]">{title}</p>
    <p className="text-xs text-slate-500 max-w-xs leading-relaxed">{description}</p>
    {action && <div className="mt-1.5">{action}</div>}
  </div>
);
