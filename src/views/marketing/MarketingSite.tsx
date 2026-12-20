import { SEO_PAGES, marketStructuredData } from './seo';
import { MARKET_PAGES, type MarketPage as MarketPageKey } from './marketPages';
import { MarketPage } from './MarketPage';
import { marketingOnly } from '../../config/frontendMode';
import { PublicPlansProvider } from './PublicPlans';
import { MarketingAssistant, useAssistant } from './MarketingAssistant';
import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { MarketingPage } from '../../domain/portalRoutes';
import { getPageTransition } from './marketingMotion';
import { MarketingMotionScope } from './MarketingMotionScope';
import { MarketingLayout, type NavigateFn } from './MarketingLayout';
import {
  ContactSection,
  FAQ_JSON_LD,
  FaqSection,
  FeaturesSection,
  FinalCtaSection,
  HowItWorksSection,
  PricingSection,
} from './MarketingSections';
import { usePageMeta } from './usePageMeta';
import { AboutPage } from './AboutPage';
import { ContactPage } from './ContactPage';
import { FeaturesPage } from './FeaturesPage';
import { PricingPage } from './PricingPage';
import { PrivacyPage } from './PrivacyPage';
import { App as SaasDesignLanding, LandingShell } from './SaasDesignLanding';

const PAGE_META = SEO_PAGES;

const ORGANIZATION_JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'Buffet QR',
  applicationCategory: 'BusinessApplication',
  operatingSystem: 'Web',
  description: PAGE_META.home.description,
};

interface MarketingSiteProps {
  page: MarketingPage;
  pathname: string;
  onNavigate: NavigateFn;
}

export const MarketingSite: React.FC<MarketingSiteProps> = props => (
  <PublicPlansProvider><MarketingAssistant><MarketingPages {...props} /></MarketingAssistant></PublicPlansProvider>
);

const MarketingPages: React.FC<MarketingSiteProps> = ({ page, pathname, onNavigate: navigate }) => {
  const open = useAssistant();
  const onNavigate: NavigateFn = (to, options) => {
    if (to === '/book-demo') open('Book a demo');
    else navigate(to, options);
  };
  const meta = PAGE_META[page];
  const market = Object.prototype.hasOwnProperty.call(MARKET_PAGES, page) ? page as MarketPageKey : undefined;
  usePageMeta({
    ...meta,
    jsonLd: market ? marketStructuredData(market) : page === 'home' ? ORGANIZATION_JSON_LD : page === 'pricing' || page === 'howItWorks' ? FAQ_JSON_LD : undefined,
  });

  const reduced = useReducedMotion();
  const pageMotion = getPageTransition(reduced);

  const content =
    market ? (
      <LandingShell page={meta.path} onNavigate={onNavigate}><MarketPage page={market} /></LandingShell>
    ) : page === 'home' ? (
      <SaasDesignLanding page="/" onNavigate={onNavigate} />
    ) : page === 'contact' && !marketingOnly ? (
      <LandingShell page="/contact" onNavigate={onNavigate}><ContactPage /></LandingShell>
    ) : page === 'about' ? (
      <LandingShell page="/about" onNavigate={onNavigate}><AboutPage /></LandingShell>
    ) : page === 'features' ? (
      <LandingShell page="/features" onNavigate={onNavigate}><FeaturesPage /></LandingShell>
    ) : page === 'pricing' ? (
      <LandingShell page="/pricing" onNavigate={onNavigate}><PricingPage /></LandingShell>
    ) : page === 'privacy' ? (
      <LandingShell page="/privacy" onNavigate={onNavigate}><PrivacyPage /></LandingShell>
    ) : page === 'contact' && marketingOnly ? (
      <LandingShell page="/contact" onNavigate={onNavigate}>
        <main className="contact-page"><div className="contact-content">
          <h1>Contact BuffetQR</h1>
          <p role="status">Online enquiries are temporarily unavailable. Please check back later.</p>
        </div></main>
      </LandingShell>
    ) : (
      <MarketingLayout pathname={pathname} onNavigate={onNavigate}>
        {page === 'howItWorks' && (
          <>
            <HowItWorksSection asPageHeading />
            <FaqSection />
            <FinalCtaSection onNavigate={onNavigate} />
          </>
        )}
      </MarketingLayout>
    );

  return (
    <AnimatePresence mode="wait">
      <motion.div key={page} {...pageMotion}>
        <MarketingMotionScope>{content}</MarketingMotionScope>
      </motion.div>
    </AnimatePresence>
  );
};

export default MarketingSite;
