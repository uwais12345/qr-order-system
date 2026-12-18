import {
  BarChart3,
  BellRing,
  ChefHat,
  Coffee,
  CreditCard,
  Hotel,
  Layers,
  type LucideIcon,
  QrCode,
  ReceiptText,
  ShieldCheck,
  Smartphone,
  Store,
  Truck,
  UtensilsCrossed,
  Wine,
} from 'lucide-react';

/**
 * Marketing copy for the public Buffet QR website.
 * Product claims here describe features that exist in this codebase.
 */

export const MARKETING_NAV: { label: string; to: string }[] = [
  { label: 'Home', to: '/' },
  { label: 'About Us', to: '/about' },
  { label: 'Features', to: '/features' },
  { label: 'How It Works', to: '/how-it-works' },
  { label: 'Pricing', to: '/pricing' },
  { label: 'Contact', to: '/contact' },
];

export interface FeatureItem {
  icon: LucideIcon;
  title: string;
  description: string;
}

export const FEATURES: FeatureItem[] = [
  {
    icon: QrCode,
    title: 'Secure table QR ordering',
    description:
      'Every table gets its own signed QR code. Guests scan, browse your live menu and order straight from their phone — no app download.',
  },
  {
    icon: UtensilsCrossed,
    title: 'Live digital menu',
    description:
      'Categories, photos, veg markers, add-ons and portion choices. Mark dishes sold out in one tap and guests see it instantly.',
  },
  {
    icon: ChefHat,
    title: 'Kitchen display system',
    description:
      'Orders land on the kitchen screen in real time with prep timers and status updates — including hands-free voice commands.',
  },
  {
    icon: BellRing,
    title: 'Real-time order tracking',
    description:
      'Accept, prepare, mark ready and serve. Guests follow their order status live and get notified when it is on the way.',
  },
  {
    icon: ReceiptText,
    title: 'Billing & GST-ready taxes',
    description:
      'Automatic CGST/SGST calculation, cashier settlement and itemised bills. Pay at the counter or accept online payments.',
  },
  {
    icon: BarChart3,
    title: 'Reports & insights',
    description:
      'Daily revenue, best-selling dishes and table activity at a glance, so you can plan staffing and menus with confidence.',
  },
  {
    icon: Layers,
    title: 'Multi-branch ready',
    description:
      'Manage branches, tables and staff roles (owner and kitchen) from one secure, isolated restaurant workspace.',
  },
  {
    icon: ShieldCheck,
    title: 'Secure by design',
    description:
      'Tenant-isolated data, hashed credentials, signed QR tokens and verified payments keep your restaurant and guests safe.',
  },
];

export const BENEFITS: { value: string; label: string }[] = [
  { value: '0', label: 'apps for guests to install' },
  { value: '1 tap', label: 'to mark a dish sold out' },
  { value: 'Live', label: 'kitchen & order updates' },
  { value: '30 days', label: 'free trial, full access' },
];

export interface StepItem {
  icon: LucideIcon;
  title: string;
  description: string;
}

export const HOW_IT_WORKS: StepItem[] = [
  {
    icon: Store,
    title: 'Book a free demo',
    description:
      'Tell us about your restaurant. Our team walks you through Buffet QR and sets up your workspace.',
  },
  {
    icon: UtensilsCrossed,
    title: 'Set up your menu & tables',
    description:
      'Activate your account, add your dishes, prices and tables. Print a unique QR code for every table.',
  },
  {
    icon: Smartphone,
    title: 'Guests scan and order',
    description:
      'Diners scan the table QR, choose dishes and place the order from their own phone in seconds.',
  },
  {
    icon: ChefHat,
    title: 'Kitchen prepares, you grow',
    description:
      'Orders flow to your kitchen display and dashboard in real time. Bill, settle and track performance.',
  },
];

export interface UseCaseItem {
  icon: LucideIcon;
  title: string;
  description: string;
}

export const USE_CASES: UseCaseItem[] = [
  {
    icon: UtensilsCrossed,
    title: 'Buffet restaurants',
    description: 'Let guests order live counters, beverages and à-la-carte add-ons from the table while the buffet keeps flowing.',
  },
  {
    icon: Wine,
    title: 'Fine & casual dining',
    description: 'Reduce wait times between courses and free your servers to focus on hospitality, not order-taking.',
  },
  {
    icon: Coffee,
    title: 'Cafés & quick service',
    description: 'Handle rush hours with self-ordering, fewer queues at the counter and faster table turnover.',
  },
  {
    icon: Hotel,
    title: 'Hotel restaurants',
    description: 'Serve multiple outlets and dining areas with separate QR codes and one central dashboard.',
  },
  {
    icon: Truck,
    title: 'Food courts & cloud kitchens',
    description: 'Run several brands or counters with isolated menus and a shared kitchen display.',
  },
  {
    icon: CreditCard,
    title: 'Multi-branch chains',
    description: 'Standardise menus and pricing, then monitor every branch from one place as you scale.',
  },
];

export const FAQS: { question: string; answer: string }[] = [
  {
    question: 'Do my guests need to download an app?',
    answer:
      'No. Guests simply scan the QR code on their table with their phone camera and the menu opens in the browser.',
  },
  {
    question: 'How does the 30-day free trial work?',
    answer:
      'Book a free demo. Once our team approves your request, you receive a secure activation link by email. You set your own password and get full access for 30 days — no payment details required to start.',
  },
  {
    question: 'What happens when my trial ends?',
    answer:
      'Your dashboard and QR ordering are paused until you choose a plan, but nothing is deleted. Your menus, tables, orders and settings stay safe and are restored the moment your subscription is active.',
  },
  {
    question: 'Can I change dishes, prices or availability anytime?',
    answer:
      'Yes. Menu changes are live instantly. You can add photos, customisation options and mark items sold out with a single tap.',
  },
  {
    question: 'How do payments for my subscription work?',
    answer:
      'Subscriptions are paid securely online via Razorpay (UPI, cards and net banking). Your plan is activated only after the payment is verified on our servers, and a GST-ready invoice is available in your dashboard.',
  },
  {
    question: 'Is my restaurant data secure?',
    answer:
      'Every restaurant workspace is fully isolated. Passwords are hashed, QR codes are cryptographically signed and we never send passwords by email.',
  },
  {
    question: 'Does it work for multiple branches?',
    answer:
      'Yes. Buffet QR supports multiple branches, each with its own tables and QR codes, managed from one workspace.',
  },
];

export const RESTAURANT_TYPES = [
  'Buffet Restaurant',
  'Fine Dining',
  'Casual Dining',
  'Quick Service / Fast Food',
  'Cafe / Bakery',
  'Cloud Kitchen',
  'Food Court',
  'Bar / Pub / Lounge',
  'Hotel Restaurant',
  'Other',
];

/** Turns a plan's feature_config JSON into human-readable bullet points. */
export function describePlanFeatures(config: Record<string, unknown> | null | undefined): string[] {
  const c = config ?? {};
  const out: string[] = [];
  if (typeof c.maxTables === 'number') out.push(`Up to ${c.maxTables} tables with QR codes`);
  out.push('Live digital menu & QR ordering');
  if (c.kdsAccess) out.push('Kitchen display system');
  out.push('Real-time order tracking');
  out.push('Billing with GST-ready taxes');
  if (typeof c.analytics === 'string') {
    out.push(`${c.analytics.charAt(0).toUpperCase()}${c.analytics.slice(1)} reports & analytics`);
  }
  if (c.customBranding) out.push('Custom restaurant branding');
  if (c.multiBranch) out.push('Multi-branch management');
  if (typeof c.maxBranches === 'number') out.push(`Up to ${c.maxBranches} branches`);
  return out;
}

const viteEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

/**
 * Contact & social details are configuration, not hard-coded copy: only values that are
 * configured via VITE_* variables are rendered, so the site never shows placeholder contacts.
 */
export const CONTACT_DETAILS = {
  email: viteEnv.VITE_CONTACT_EMAIL?.trim() || '',
  phone: viteEnv.VITE_CONTACT_PHONE?.trim() || '',
  address: viteEnv.VITE_CONTACT_ADDRESS?.trim() || '',
};

export const SOCIAL_LINKS: { label: string; href: string }[] = [
  { label: 'LinkedIn', href: viteEnv.VITE_SOCIAL_LINKEDIN?.trim() || '' },
  { label: 'Instagram', href: viteEnv.VITE_SOCIAL_INSTAGRAM?.trim() || '' },
  { label: 'Facebook', href: viteEnv.VITE_SOCIAL_FACEBOOK?.trim() || '' },
  { label: 'X (Twitter)', href: viteEnv.VITE_SOCIAL_X?.trim() || '' },
  { label: 'YouTube', href: viteEnv.VITE_SOCIAL_YOUTUBE?.trim() || '' },
].filter((s) => /^https:\/\//.test(s.href));
