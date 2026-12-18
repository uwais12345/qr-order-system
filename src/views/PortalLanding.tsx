import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Menu,
  QrCode,
  ShieldCheck,
  Store,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { ServeQRLogo } from '../components/ServeQRLogo';
import { QrCodeDisplay } from '../components/QrCodeDisplay';
import { buildTableQrPath } from '../domain/serveqrLogic';
import { useServeQR } from '../store/ServeQRStore';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

// Scroll-reveal helper: fades + slides up when in viewport
const fadeUp = {
  hidden: { opacity: 0, y: 28 },
  visible: (delay = 0) => ({
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, delay, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] },
  }),
};

interface PortalLandingProps {
  onNavigate: (path: string) => void;
}

export const PortalLanding: React.FC<PortalLandingProps> = ({ onNavigate }) => {
  const {
    state,
    scannableOrigin,
    demoQrRestaurants,
  } = useServeQR();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  useBodyScrollLock(mobileNavOpen);

  const demoOptions = useMemo(() => {
    if (demoQrRestaurants.length > 0) {
      return demoQrRestaurants.map((r) => ({
        slug: r.slug,
        name: r.name,
        branchName: r.branchName,
        tables: r.tables.map((t) => ({
          id: t.id,
          tableNumber: t.tableCode,
          qrPath: t.qrPath,
        })),
      }));
    }
    const abc = state.restaurants.find((r) => r.slug === 'abc-restaurant') ?? state.restaurants[0];
    if (!abc) return [];
    const tables = state.tables.filter((t) => t.restaurantId === abc.id);
    return [
      {
        slug: abc.slug,
        name: abc.name,
        branchName: abc.branches[0]?.name ?? `${abc.city} Branch`,
        tables: tables.map((t) => ({
          id: t.id,
          tableNumber: t.tableNumber,
          qrPath: buildTableQrPath(abc.slug, t.tableNumber, t.branchId, t.qrVersion),
        })),
      },
    ];
  }, [demoQrRestaurants, state.restaurants, state.tables]);

  const [selectedSlug, setSelectedSlug] = useState<string>('abc-restaurant');
  const [selectedTableCode, setSelectedTableCode] = useState<string>('T01');

  const activeDemoRestaurant =
    demoOptions.find((r) => r.slug === selectedSlug) ?? demoOptions[0] ?? null;
  const demoTables = activeDemoRestaurant?.tables ?? [];
  const activeDemoTable =
    demoTables.find((t) => t.tableNumber === selectedTableCode) ?? demoTables[0] ?? null;

  const qrPath = activeDemoTable?.qrPath ?? '/menu/abc-restaurant?table=T01';
  const qrUrl = `${scannableOrigin.replace(/\/+$/, '')}${qrPath}`;

  return (
    <div className="min-h-screen bg-[#F7F9FC] text-[#202938] flex flex-col">
      {/* Top Bar — mobile hamburger + desktop inline nav */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B] rounded-lg shrink-0"
            aria-label="Buffet QR Home"
          >
            <ServeQRLogo size="md" />
          </button>

          {/* Desktop nav */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            <button type="button" onClick={() => onNavigate('/super-admin/login')}
              className="hover:text-[#172B4D] transition-colors whitespace-nowrap cursor-pointer">
              Super Admin
            </button>
            <button type="button" onClick={() => onNavigate('/restaurant/login')}
              className="hover:text-[#172B4D] transition-colors whitespace-nowrap cursor-pointer">
              Restaurant Portal
            </button>
            <button type="button" onClick={() => onNavigate(qrPath)}
              className="hover:text-[#172B4D] transition-colors whitespace-nowrap cursor-pointer">
              Guest QR Menu
            </button>
            <a href="#workflow" className="hover:text-[#172B4D] transition-colors whitespace-nowrap">
              How It Works
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/restaurant/login')}
              className="hidden sm:inline-flex px-4 py-2 text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-lg transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B] focus-visible:ring-offset-2"
            >
              Open Workspace
            </button>
            {/* Mobile hamburger */}
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="md:hidden p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-600 hover:text-[#172B4D] hover:bg-slate-100 transition-colors cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile full-screen nav drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Mobile navigation">
          <div
            className="absolute inset-0 bg-slate-900/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="absolute top-0 right-0 h-full w-72 max-w-[85vw] bg-white shadow-2xl flex flex-col">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200">
              <ServeQRLogo size="sm" />
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 cursor-pointer"
                aria-label="Close navigation"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-4 space-y-1 overflow-y-auto" aria-label="Mobile navigation">
              {[
                { label: 'Super Admin Console', path: '/super-admin/login' },
                { label: 'Restaurant Portal', path: '/restaurant/login' },
                { label: 'Guest QR Menu (Demo)', path: qrPath },
              ].map((item) => (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => { onNavigate(item.path); setMobileNavOpen(false); }}
                  className="w-full flex items-center gap-3 px-3.5 py-3 min-h-[48px] rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-[#172B4D] transition-colors cursor-pointer text-left"
                >
                  {item.label}
                </button>
              ))}
              <a
                href="#workflow"
                onClick={() => setMobileNavOpen(false)}
                className="flex items-center gap-3 px-3.5 py-3 min-h-[48px] rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-[#172B4D] transition-colors"
              >
                How It Works
              </a>
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => { onNavigate('/restaurant/login'); setMobileNavOpen(false); }}
                className="w-full py-3 min-h-[48px] text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-lg transition-colors cursor-pointer"
              >
                Open Workspace
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1">
        {/* Hero Split */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 pb-10 sm:pt-12 sm:pb-14 lg:pt-16 lg:pb-18">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            <motion.div
              className="lg:col-span-7 flex flex-col justify-center"
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, margin: "-60px" }}
              variants={fadeUp}
            >
              <p className="text-sm font-semibold text-[#087F5B] mb-3">
                Scan. Order. Enjoy.
              </p>
              <h1
                className="font-display font-bold text-[#172B4D] text-4xl sm:text-5xl tracking-tight leading-[1.12] max-w-2xl"
                style={{ textWrap: 'balance' }}
              >
                Multi-restaurant QR dining, kitchen display, and billing in one workspace.
              </h1>
              <p className="mt-5 text-base text-slate-600 leading-relaxed max-w-xl">
                Buffet QR digitizes dine-in service from platform onboarding to table-side settlement.
                Guests scan their table QR code without creating an account, orders flow straight to
                the Kitchen Display, and cashiers settle individual or combined table bills.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => onNavigate('/super-admin/login')}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#172B4D] hover:bg-[#10203A] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Super Admin Console
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/restaurant/login')}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Restaurant Owner Login
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate(qrPath)}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-[#172B4D] bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Launch Table T01 QR
                </button>
              </div>
            </motion.div>

            {/* Live Scannable QR Preview Card */}
            <motion.div
              className="lg:col-span-5 flex"
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, margin: "-60px" }}
              custom={0.1}
              variants={fadeUp}
            >
              <div className="w-full bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-4 pb-5 border-b border-slate-100">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-slate-500">Live Table QR Demo</p>
                      <h2 className="text-lg font-bold text-[#172B4D] mt-0.5 truncate">
                        {activeDemoRestaurant?.name ?? 'ABC Restaurant'}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {activeDemoRestaurant?.branchName ?? 'Main Branch – Bengaluru'} · Table{' '}
                        {activeDemoTable?.tableNumber ?? 'T01'}
                      </p>
                      {demoOptions.length > 1 && (
                        <select
                          aria-label="Select restaurant for live QR preview"
                          value={activeDemoRestaurant?.slug ?? ''}
                          onChange={(e) => {
                            const nextSlug = e.target.value;
                            setSelectedSlug(nextSlug);
                            const nextRest = demoOptions.find((r) => r.slug === nextSlug);
                            setSelectedTableCode(nextRest?.tables[0]?.tableNumber ?? 'T01');
                          }}
                          className="mt-2 px-2.5 py-1 text-xs font-medium text-[#172B4D] bg-slate-50 border border-slate-200 rounded-md cursor-pointer max-w-full"
                        >
                          {demoOptions.map((opt) => (
                            <option key={opt.slug} value={opt.slug}>
                              {opt.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    <span className="font-mono text-sm font-semibold text-[#087F5B] tabular-nums shrink-0">
                      {activeDemoTable?.tableNumber ?? 'T01'}
                    </span>
                  </div>

                  <div className="py-6 flex flex-col items-center">
                    <QrCodeDisplay
                      value={qrUrl}
                      size={192}
                      alt={`Scannable QR code for ${activeDemoRestaurant?.name ?? 'ABC Restaurant'} Table ${activeDemoTable?.tableNumber ?? 'T01'}`}
                    />
                    <p className="mt-4 text-xs text-slate-500 font-mono text-center truncate max-w-full px-2">
                      {qrUrl}
                    </p>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 overflow-x-auto">
                    {demoTables.slice(0, 5).map((table) => {
                      const isSelected = table.tableNumber === activeDemoTable?.tableNumber;
                      return (
                        <button
                          key={table.id}
                          type="button"
                          onClick={() => setSelectedTableCode(table.tableNumber)}
                          className={`px-2.5 py-1.5 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            isSelected
                              ? 'bg-[#087F5B] text-white'
                              : 'text-[#172B4D] bg-slate-100 hover:bg-emerald-50 hover:text-[#06674A]'
                          }`}
                        >
                          {table.tableNumber}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate(qrPath)}
                    className="text-sm font-semibold text-[#087F5B] hover:text-[#06674A] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Test QR
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Three Primary Actors */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-12 sm:pb-16">
          <div className="border-t border-slate-200 pt-12">
            <motion.h2
              className="font-display text-2xl font-bold text-[#172B4D]"
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, margin: "-40px" }}
              variants={fadeUp}
            >
              Three focused workspaces, strict tenant isolation
            </motion.h2>
            <motion.p
              className="text-sm text-slate-600 mt-1.5 max-w-2xl"
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, margin: "-40px" }}
              custom={0.08}
              variants={fadeUp}
            >
              Every role operates inside its own boundary with synchronized live order data across
              table ordering, kitchen preparation, and billing.
            </motion.p>

            <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
              <motion.article
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between card-interactive"
                initial="hidden"
                whileInView="visible"
                viewport={{ once: true, margin: "-40px" }}
                custom={0}
                variants={fadeUp}
              >
                <div>
                  <div className="w-10 h-10 rounded-lg bg-[#172B4D]/8 text-[#172B4D] flex items-center justify-center mb-4">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#172B4D]">
                    1. Super Admin
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Onboard restaurants in a 4-step workflow, assign subscription plans, monitor
                    platform revenue and orders, and inspect workspaces without altering live
                    operations.
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-xs font-mono text-slate-500">admin@serveqr.io</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('/super-admin/login')}
                    className="text-sm font-semibold text-[#087F5B] hover:text-[#06674A] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    Sign in <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </motion.article>

              <motion.article
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between card-interactive"
                initial="hidden"
                whileInView="visible"
                viewport={{ once: true, margin: "-40px" }}
                custom={0.08}
                variants={fadeUp}
              >
                <div>
                  <div className="w-10 h-10 rounded-lg bg-[#087F5B]/10 text-[#087F5B] flex items-center justify-center mb-4">
                    <Store className="w-5 h-5" />
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#172B4D]">
                    2. Restaurant Owner
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Manage menu categories, pricing and customizations, floor tables, scannable QR
                    codes, live Kitchen Display System (KDS), cashier billing, and analytics.
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-xs font-mono text-slate-500">testing@mydeen.com</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('/restaurant/login')}
                    className="text-sm font-semibold text-[#087F5B] hover:text-[#06674A] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    Sign in <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </motion.article>

              <motion.article
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between card-interactive"
                initial="hidden"
                whileInView="visible"
                viewport={{ once: true, margin: "-40px" }}
                custom={0.16}
                variants={fadeUp}
              >
                <div>
                  <div className="w-10 h-10 rounded-lg bg-[#087F5B]/10 text-[#087F5B] flex items-center justify-center mb-4">
                    <QrCode className="w-5 h-5" />
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#172B4D]">
                    3. Dine-In Customer
                  </h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                    Scan any table QR code to open the restaurant menu immediately—zero registration.
                    Multiple guests at the same table place independent orders and track live kitchen
                    progress.
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-xs font-mono text-slate-500">Table T01 · Guest Session</span>
                  <button
                    type="button"
                    onClick={() => onNavigate(qrPath)}
                    className="text-sm font-semibold text-[#087F5B] hover:text-[#06674A] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    Open Menu <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </motion.article>
            </div>
          </div>
        </section>

        {/* End-to-End Flow Summary */}
        <section id="workflow" className="bg-white border-t border-slate-200 py-14">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <motion.h2
              className="font-display text-xl font-bold text-[#172B4D]"
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, margin: "-40px" }}
              variants={fadeUp}
            >
              End-to-end dining workflow
            </motion.h2>
            <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-6">
              {[
                {
                  step: '01. Platform Setup',
                  desc: 'Super Admin registers restaurant, assigns plan, and provisions isolated workspace.',
                },
                {
                  step: '02. Menu & QR Setup',
                  desc: 'Owner adds dishes, configures dining tables, and prints unique table QR codes.',
                },
                {
                  step: '03. Guest Ordering',
                  desc: 'Diners scan table QR, customize dishes, and order without creating an account.',
                },
                {
                  step: '04. Kitchen Display',
                  desc: 'Tickets appear live on KDS; staff advance status from Accepted to Served.',
                },
                {
                  step: '05. Flexible Billing',
                  desc: 'Cashier settles individual guest bills or combined table bills with receipts.',
                },
              ].map((item, idx) => (
                <motion.div
                  key={item.step}
                  className="pt-4 border-t border-slate-200"
                  initial="hidden"
                  whileInView="visible"
                  viewport={{ once: true, margin: "-20px" }}
                  custom={idx * 0.07}
                  variants={fadeUp}
                >
                  <p className="font-display text-sm font-bold text-[#172B4D]">{item.step}</p>
                  <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{item.desc}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-[#F7F9FC] border-t border-slate-200 py-6 safe-pb">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <UtensilsCrossed className="w-3.5 h-3.5 text-[#087F5B]" />
            <span>Buffet QR · QR-Based Restaurant Ordering &amp; Management Platform</span>
          </div>
          <span>Interactive multi-tenant prototype · Shared local session sync</span>
        </div>
      </footer>
    </div>
  );
};
