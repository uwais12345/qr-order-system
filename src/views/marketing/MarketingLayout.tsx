import { marketingOnly } from '../../config/frontendMode';
import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Mail, Menu, Phone, X } from 'lucide-react';
import { ServeQRLogo } from '../../components/ServeQRLogo';
import { PrivacyFooterLinks } from './PrivacyFooterLinks';
import { CONTACT_DETAILS, MARKETING_NAV, SOCIAL_LINKS } from './marketingContent';

export type NavigateFn = (to: string, options?: { replace?: boolean }) => void;

interface MarketingLinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  to: string;
  onNavigate: NavigateFn;
}

/** Real <a href> (crawlable, middle-click friendly) with client-side navigation. */
export const MarketingLink: React.FC<MarketingLinkProps> = ({ to, onNavigate, onClick, children, ...rest }) => (
  <a
    href={to}
    onClick={(e) => {
      onClick?.(e);
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      onNavigate(to);
    }}
    {...rest}
  >
    {children}
  </a>
);

export const PrimaryCta: React.FC<{
  onNavigate: NavigateFn;
  label?: string;
  size?: 'md' | 'lg';
  className?: string;
}> = ({ onNavigate, label = 'Book a Free Demo', size = 'md', className = '' }) => (
  <MarketingLink
    to="/book-demo"
    onNavigate={onNavigate}
    className={`group inline-flex items-center justify-center gap-2 rounded-xl bg-[#087F5B] font-semibold text-white shadow-[0_10px_30px_-10px_rgba(8,127,91,0.7)] transition-all hover:bg-[#06674A] focus-visible:outline-offset-4 ${
      size === 'lg' ? 'px-6 py-3.5 text-base' : 'px-4 py-2.5 text-sm'
    } ${className}`}
  >
    {label}
    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
  </MarketingLink>
);

interface MarketingLayoutProps {
  pathname: string;
  onNavigate: NavigateFn;
  children: React.ReactNode;
}

export const MarketingLayout: React.FC<MarketingLayoutProps> = ({ pathname, onNavigate, children }) => {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMobileOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen]);

  const isActive = (to: string) => (to === '/' ? pathname === '/' : pathname.startsWith(to));

  return (
    <div className="min-h-screen bg-white text-[#1B2230] flex flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Skip to content
      </a>

      <header
        className={`sticky top-0 z-50 transition-all duration-300 ${
          scrolled ? 'bg-white/90 backdrop-blur-xl border-b border-slate-200/80 shadow-[0_6px_24px_-18px_rgba(15,23,42,0.35)]' : 'bg-white/60 backdrop-blur-md border-b border-transparent'
        }`}
      >
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <MarketingLink to="/" onNavigate={onNavigate} aria-label="Buffet QR home" className="rounded-lg">
            <ServeQRLogo size="md" darkColor="#161412" />
          </MarketingLink>

          <nav aria-label="Primary" className="hidden lg:flex items-center gap-1">
            {MARKETING_NAV.map((item) => (
              <MarketingLink
                key={item.to}
                to={item.to}
                onNavigate={onNavigate}
                aria-current={isActive(item.to) ? 'page' : undefined}
                className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive(item.to) ? 'text-[#087F5B]' : 'text-slate-600 hover:text-[#161412] hover:bg-slate-100/70'
                }`}
              >
                {item.label}
              </MarketingLink>
            ))}
          </nav>

          <div className="hidden lg:flex items-center gap-2">
            {!marketingOnly && <MarketingLink
              to="/login"
              onNavigate={onNavigate}
              className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:text-[#161412] hover:bg-slate-100/70"
            >
              Login
            </MarketingLink>}
            <PrimaryCta onNavigate={onNavigate} />
          </div>

          <button
            type="button"
            className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav"
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        <AnimatePresence>
          {mobileOpen && (
            <motion.nav
              id="mobile-nav"
              aria-label="Mobile"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="lg:hidden overflow-hidden border-t border-slate-200 bg-white"
            >
              <div className="space-y-1 px-4 py-4">
                {MARKETING_NAV.map((item) => (
                  <MarketingLink
                    key={item.to}
                    to={item.to}
                    onNavigate={onNavigate}
                    aria-current={isActive(item.to) ? 'page' : undefined}
                    className={`block rounded-lg px-3 py-2.5 text-base font-medium ${
                      isActive(item.to) ? 'bg-emerald-50 text-[#087F5B]' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {item.label}
                  </MarketingLink>
                ))}
                <div className="grid grid-cols-2 gap-2 pt-3">
                  {!marketingOnly && <MarketingLink
                    to="/login"
                    onNavigate={onNavigate}
                    className="rounded-xl border border-slate-300 px-4 py-2.5 text-center text-sm font-semibold text-slate-700"
                  >
                    Login
                  </MarketingLink>}
                  <PrimaryCta onNavigate={to => { setMobileOpen(false); onNavigate(to); }} label="Book a Demo" />
                </div>
              </div>
            </motion.nav>
          )}
        </AnimatePresence>
      </header>

      <main id="main-content" className="flex-1">
        {children}
      </main>

      <footer className="bg-[#0F1412] text-slate-300" aria-labelledby="footer-heading">
        <h2 id="footer-heading" className="sr-only">
          Footer
        </h2>
        <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="grid gap-10 md:grid-cols-12">
            <div className="md:col-span-4 space-y-4">
              <ServeQRLogo variant="light" size="md" showTagline />
              <p className="max-w-xs text-sm leading-relaxed text-slate-400">
                Digital QR ordering, kitchen display and billing for modern restaurants â€” set up in a day.
              </p>
              {(CONTACT_DETAILS.email || CONTACT_DETAILS.phone) && (
                <ul className="space-y-2 text-sm">
                  {CONTACT_DETAILS.email && (
                    <li>
                      <a href={`mailto:${CONTACT_DETAILS.email}`} className="inline-flex items-center gap-2 hover:text-white">
                        <Mail className="h-4 w-4" aria-hidden="true" /> {CONTACT_DETAILS.email}
                      </a>
                    </li>
                  )}
                  {CONTACT_DETAILS.phone && (
                    <li>
                      <a href={`tel:${CONTACT_DETAILS.phone.replace(/\s+/g, '')}`} className="inline-flex items-center gap-2 hover:text-white">
                        <Phone className="h-4 w-4" aria-hidden="true" /> {CONTACT_DETAILS.phone}
                      </a>
                    </li>
                  )}
                </ul>
              )}
            </div>

            <FooterColumn
              title="Product"
              onNavigate={onNavigate}
              links={[
                { label: 'Features', to: '/features' },
                { label: 'How It Works', to: '/how-it-works' },
                { label: 'Pricing', to: '/pricing' },
              ]}
            />
            <FooterColumn
              title="Company"
              onNavigate={onNavigate}
              links={[
                { label: 'About Us', to: '/about' },
                { label: 'Contact', to: '/contact' },
                { label: 'Book a Free Demo', to: '/book-demo' },
              ]}
            />
            {!marketingOnly && <FooterColumn
              title="Account"
              onNavigate={onNavigate}
              links={[
                { label: 'Restaurant Login', to: '/login' },
                { label: 'Subscription', to: '/subscription' },
              ]}
            />}

            {SOCIAL_LINKS.length > 0 && (
              <div className="md:col-span-2">
                <h3 className="text-sm font-semibold text-white">Follow us</h3>
                <ul className="mt-4 space-y-2.5 text-sm">
                  {SOCIAL_LINKS.map((s) => (
                    <li key={s.label}>
                      <a href={s.href} target="_blank" rel="noopener noreferrer" className="hover:text-white">
                        {s.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="mt-12 flex flex-col gap-3 border-t border-white/10 pt-6 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
            <p>&copy; {new Date().getFullYear()} Buffet QR. All rights reserved.</p>
            <PrivacyFooterLinks />
            <p>Made for restaurants in India Â· Prices in INR</p>
          </div>
        </div>
      </footer>
    </div>
  );
};

const FooterColumn: React.FC<{
  title: string;
  links: { label: string; to: string }[];
  onNavigate: NavigateFn;
}> = ({ title, links, onNavigate }) => (
  <div className="md:col-span-2">
    <h3 className="text-sm font-semibold text-white">{title}</h3>
    <ul className="mt-4 space-y-2.5 text-sm">
      {links.map((l) => (
        <li key={l.to}>
          <MarketingLink to={l.to} onNavigate={onNavigate} className="hover:text-white">
            {l.label}
          </MarketingLink>
        </li>
      ))}
    </ul>
  </div>
);
