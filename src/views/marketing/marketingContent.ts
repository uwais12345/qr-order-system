import {
  BarChart3,
  BellRing,
  ChefHat,
  Coffee,
  Hotel,
  Layers,
  type LucideIcon,
  QrCode,
  ReceiptText,
  ShieldCheck,
  Smartphone,
  Store,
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
    description: 'Guests can order drinks and made-to-order dishes from their table while they enjoy the buffet.',
  },
  {
    icon: Wine,
    title: 'Fine & casual dining',
    description: 'Guests can add a course or leave a note for the kitchen without waiting for a server.',
  },
  {
    icon: Coffee,
    title: 'Cafés & quick service',
    description: 'Let guests scan, choose extras and send their order to the kitchen during the rush.',
  },
  {
    icon: Hotel,
    title: 'Hotel restaurants',
    description: 'Give each table its own QR code so staff can see where to serve each order.',
  },
  {
    icon: ChefHat,
    title: 'Food courts & cloud kitchens',
    description: 'Use the kitchen display to track incoming orders and mark dishes ready for pickup.',
  },
  {
    icon: Store,
    title: 'Multi-branch chains',
    description: 'Manage branches in one workspace, with separate tables and QR codes for each location.',
  },
];

export const FAQS: { question: string; answer: string; showOnHomepage?: boolean }[] = [
  {
    showOnHomepage: true,
    question: 'Do my guests need to download an app?',
    answer:
      'No. Guests simply scan the QR code on their table with their phone camera and the menu opens in the browser.',
  },
  {
    question: 'How does the free trial work?',
    answer:
      'Request a demo to discuss onboarding. After approval, use your secure activation link to set your password. Trial availability and duration depend on your workspace configuration.',
  },
  {
    question: 'What happens when my trial ends?',
    answer:
      'Your dashboard and QR ordering are paused until you choose a plan, but nothing is deleted. Your menus, tables, orders and settings stay safe and are restored the moment your subscription is active.',
  },
  {
    showOnHomepage: true,
    question: 'Can I change dishes, prices or availability anytime?',
    answer:
      'Yes. In Menu Management, you can edit dishes, update prices and mark items as sold out without reprinting your table QR codes.',
  },
  {
    showOnHomepage: true,
    question: 'How do payments for my subscription work?',
    answer:
      'Choose a plan in your restaurant dashboard. When online payment is available, you can pay through Razorpay. Your plan activates once the payment is verified.',
  },
  {
    question: 'Is my restaurant data secure?',
    answer:
      'Every restaurant workspace is fully isolated. Passwords are hashed, QR codes are cryptographically signed and we never send passwords by email.',
  },
  {
    showOnHomepage: true,
    question: 'Does it work for multiple branches?',
    answer:
      'Yes. You can manage multiple branches from one BuffetQR workspace, with separate tables and QR codes for each branch.',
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
export function describePlanFeatures(config: Record<string, unknown> | null | undefined, publicOnly = false): string[] {
  const c = config ?? {};
  const out: string[] = [];
  if (typeof c.maxTables === 'number') out.push(`Up to ${c.maxTables} tables with QR codes`);
  if (!publicOnly || c.digitalMenu) out.push('Live digital menu & QR ordering');
  if (c.kdsAccess) out.push('Kitchen display system');
  if (!publicOnly || c.orderTracking) out.push('Real-time order tracking');
  if (!publicOnly || c.billing) out.push('Billing with GST-ready taxes');
  if (typeof c.analytics === 'string') {
    out.push(`${c.analytics.charAt(0).toUpperCase()}${c.analytics.slice(1)} reports & analytics`);
  }
  if (c.customBranding) out.push('Custom restaurant branding');
  if (c.multiBranch) out.push('Multi-branch management');
  if (typeof c.maxBranches === 'number') out.push(`Up to ${c.maxBranches} branch${c.maxBranches === 1 ? '' : 'es'}`);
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


export const LANDING_FAQ = [
  [
    "What devices do I need to use BuffetQR?",
    "Staff can use a phone, tablet or computer with a modern browser. Guests need a phone that can scan a QR code.",
  ],
  [
    "How does BuffetQR pricing work?",
    "BuffetQR offers subscription plans. Visit Pricing to see the current plans, available billing cycles and included features. Contact sales for questions about your requirements.",
  ],
  [
    "What happens if the internet connection drops?",
    "Some previously loaded screens may remain available, but placing orders and verifying payments require a connection. Reconnect and check the order or payment status before retrying.",
  ],
  [
    "How do I get my restaurant set up?",
    "Request a demo and have your menu and table list ready. After your restaurant account is provisioned and activated, add menu items and prices, configure tables, generate table QR codes and test an order.",
  ],
  ...FAQS.filter(faq => faq.showOnHomepage).map(({ question, answer }) => [question, answer]),
];
