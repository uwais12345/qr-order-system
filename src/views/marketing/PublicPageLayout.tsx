import type { ReactNode } from 'react';
import type { NavigateFn } from './MarketingLayout';
import { MarketingAssistant } from './MarketingAssistant';
import { PublicPlansProvider } from './PublicPlans';
import { LandingShell } from './SaasDesignLanding';

export function PublicPageLayout({ page, onNavigate, children }: {
  page: string;
  onNavigate: NavigateFn;
  children: ReactNode;
}) {
  return <PublicPlansProvider><MarketingAssistant>
    <LandingShell page={page} onNavigate={onNavigate}>{children}</LandingShell>
  </MarketingAssistant></PublicPlansProvider>;
}
