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
import { FeaturesPage } from './FeaturesPage';
import { PricingPage } from './PricingPage';
import { PrivacyPage } from './PrivacyPage';
import { App as SaasDesignLanding, LandingShell } from './SaasDesignLanding';

const PAGE_META: Record<MarketingPage, { title: string; description: string; path: string }> = {
  home: {
    title: 'Buffet QR — QR Code Ordering System for Restaurants',
    description:
      'BuffetQR connects table QR ordering, digital menus, kitchen displays, billing and restaurant reports.',
    path: '/',
  },
  about: {
    title: 'About Us | BuffetQR',
    description: 'Meet BuffetQR, the restaurant technology platform connecting digital menus, QR ordering, kitchen operations and billing.',
    path: '/about',
  },
  features: {
    title: 'Features — QR Ordering, Kitchen Display & Billing',
    description:
      'Secure table QR ordering, live digital menus, kitchen display, real-time order tracking, GST-ready billing, reports and multi-branch management.',
    path: '/features',
  },
  howItWorks: {
    title: 'How It Works',
    description: 'Go from free demo to your first QR order in four simple steps — no hardware and no app for guests.',
    path: '/how-it-works',
  },
  pricing: {
    title: 'Pricing',
    description: 'Explore available BuffetQR subscription plans for your restaurant.',
    path: '/pricing',
  },
  contact: {
    title: 'Contact Us',
    description: 'Talk to the Buffet QR team and book a free demo for your restaurant.',
    path: '/contact',
  },
  privacy: {
    title: 'Privacy Policy | BuffetQR',
    description: 'Learn how BuffetQR uses browser storage and external services on its public website.',
    path: '/privacy',
  },
};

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
  usePageMeta({
    ...meta,
    jsonLd: page === 'home' ? ORGANIZATION_JSON_LD : page === 'pricing' || page === 'howItWorks' ? FAQ_JSON_LD : undefined,
  });

  const reduced = useReducedMotion();
  const pageMotion = getPageTransition(reduced);

  const content =
    page === 'home' ? (
      <SaasDesignLanding page="/" onNavigate={onNavigate} />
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
        {page === 'contact' && (
          <>
            <ContactSection onNavigate={onNavigate} asPageHeading />
            <FaqSection />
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
