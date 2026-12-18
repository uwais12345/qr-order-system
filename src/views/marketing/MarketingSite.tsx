import React from 'react';
import type { MarketingPage } from '../../domain/portalRoutes';
import { MarketingLayout, type NavigateFn } from './MarketingLayout';
import {
  AboutSection,
  ContactSection,
  FAQ_JSON_LD,
  FaqSection,
  FeaturesSection,
  FinalCtaSection,
  HeroSection,
  HowItWorksSection,
  IntroSection,
  PricingSection,
  UseCasesSection,
} from './MarketingSections';
import { usePageMeta } from './usePageMeta';

const PAGE_META: Record<MarketingPage, { title: string; description: string; path: string }> = {
  home: {
    title: 'Buffet QR — QR Code Ordering System for Restaurants',
    description:
      'Buffet QR lets restaurant guests scan a table QR code and order from their phone. Live menu, kitchen display, billing and reports. Start a 30-day free trial.',
    path: '/',
  },
  about: {
    title: 'About Us',
    description: 'Learn about Buffet QR, the digital dine-in ordering platform built with and for restaurants.',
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
    description: 'Simple monthly and yearly plans for restaurants of every size, with a 30-day free trial.',
    path: '/pricing',
  },
  contact: {
    title: 'Contact Us',
    description: 'Talk to the Buffet QR team and book a free demo for your restaurant.',
    path: '/contact',
  },
};

const ORGANIZATION_JSON_LD = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'Buffet QR',
  applicationCategory: 'BusinessApplication',
  operatingSystem: 'Web',
  description: PAGE_META.home.description,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR', description: '30-day free trial' },
};

interface MarketingSiteProps {
  page: MarketingPage;
  pathname: string;
  onNavigate: NavigateFn;
}

export const MarketingSite: React.FC<MarketingSiteProps> = ({ page, pathname, onNavigate }) => {
  const meta = PAGE_META[page];
  usePageMeta({
    ...meta,
    jsonLd: page === 'home' ? ORGANIZATION_JSON_LD : page === 'pricing' || page === 'howItWorks' ? FAQ_JSON_LD : undefined,
  });

  return (
    <MarketingLayout pathname={pathname} onNavigate={onNavigate}>
      {page === 'home' && (
        <>
          <HeroSection onNavigate={onNavigate} />
          <IntroSection />
          <FeaturesSection />
          <HowItWorksSection />
          <UseCasesSection />
          <PricingSection onNavigate={onNavigate} />
          <FaqSection />
          <ContactSection onNavigate={onNavigate} />
          <FinalCtaSection onNavigate={onNavigate} />
        </>
      )}
      {page === 'about' && (
        <>
          <AboutSection />
          <HowItWorksSection />
          <FinalCtaSection onNavigate={onNavigate} />
        </>
      )}
      {page === 'features' && (
        <>
          <FeaturesSection asPageHeading />
          <UseCasesSection />
          <FinalCtaSection onNavigate={onNavigate} />
        </>
      )}
      {page === 'howItWorks' && (
        <>
          <HowItWorksSection asPageHeading />
          <FaqSection />
          <FinalCtaSection onNavigate={onNavigate} />
        </>
      )}
      {page === 'pricing' && (
        <>
          <PricingSection onNavigate={onNavigate} asPageHeading />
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
};

export default MarketingSite;
