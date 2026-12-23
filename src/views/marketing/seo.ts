import { MARKET_PAGES } from './marketPages';
export const SITE_URL = 'https://buffetqr.in';
const DEFAULT_IMAGE = SITE_URL + '/social-preview.png';
const BRAND_LOGO_PNG = SITE_URL + '/icons/icon-512.png';

const TAMIL_NADU_CITIES = [
  'Chennai',
  'Coimbatore',
  'Madurai',
  'Tiruchirappalli',
  'Salem',
  'Tirunelveli',
  'Erode',
  'Vellore',
  'Thoothukudi',
  'Nagercoil',
];

export const SEO_PAGES = {
  home: {
    path: '/',
    title: 'BuffetQR — QR Food Ordering System for Restaurants in Tamil Nadu & India',
    description:
      'BuffetQR (Buffet QR) is a connected QR food ordering system with digital menus, table ordering, kitchen display (KDS) and GST-ready billing for restaurants, cafes and hotel dining across Tamil Nadu and India.',
  },
  features: {
    path: '/features',
    title: 'QR Food Ordering System Features — Menu, KDS & Billing | BuffetQR',
    description:
      'Explore signed table QR ordering, live digital menus, real-time kitchen display (KDS) with voice commands, order tracking, GST billing and multi-branch management in BuffetQR.',
  },
  howItWorks: {
    path: '/how-it-works',
    title: 'How Our QR Food Ordering System Works | BuffetQR',
    description:
      'See how restaurants set up digital menus, print table QR codes, receive instant kitchen orders and settle bills with BuffetQR in 4 simple steps.',
  },
  pricing: {
    path: '/pricing',
    title: 'QR Food Ordering System Pricing & Plans | BuffetQR',
    description:
      'Compare current BuffetQR subscription plans for restaurants, cafes, biryani outlets and multi-branch chains in Tamil Nadu and across India.',
  },
  about: {
    path: '/about',
    title: 'About BuffetQR | Restaurant QR Food Ordering Platform',
    description:
      'Learn how BuffetQR (Buffet QR) connects digital menus, table ordering, kitchen operations and counter billing for modern restaurants across Tamil Nadu and India.',
  },
  contact: {
    path: '/contact',
    title: 'Contact BuffetQR — Book a QR Ordering Demo | Tamil Nadu & India',
    description:
      'Book a free demo or contact BuffetQR for restaurant QR food ordering software, plans and onboarding across Chennai, Coimbatore, Madurai, Trichy, Salem, Tirunelveli and India.',
  },
  privacy: {
    path: '/privacy',
    title: 'Privacy Policy | BuffetQR',
    description:
      'Read how BuffetQR uses browser storage and external services on its public website.',
  },
  ...MARKET_PAGES,
};

const CORE_LABELS: Record<string, string> = {
  '/features': 'Features',
  '/how-it-works': 'How It Works',
  '/pricing': 'Pricing',
  '/about': 'About Us',
  '/contact': 'Contact Us',
  '/privacy': 'Privacy Policy',
};

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export function structuredData() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': SITE_URL + '/#organization',
        name: 'BuffetQR',
        alternateName: ['Buffet QR', 'BuffetQR India'],
        url: SITE_URL + '/',
        logo: {
          '@type': 'ImageObject',
          url: BRAND_LOGO_PNG,
          width: 512,
          height: 512,
        },
        description:
          'BuffetQR is a multi-restaurant QR food ordering system connecting digital menus, table QR ordering, kitchen displays and GST-ready billing across Tamil Nadu and India.',
        areaServed: [
          { '@type': 'Country', name: 'India' },
          { '@type': 'State', name: 'Tamil Nadu' },
          ...TAMIL_NADU_CITIES.map((name) => ({ '@type': 'City', name })),
        ],
      },
      {
        '@type': 'WebSite',
        '@id': SITE_URL + '/#website',
        name: 'BuffetQR',
        alternateName: 'Buffet QR',
        url: SITE_URL + '/',
        inLanguage: 'en-IN',
        publisher: { '@id': SITE_URL + '/#organization' },
      },
      {
        '@type': 'SoftwareApplication',
        '@id': SITE_URL + '/#software',
        name: 'BuffetQR',
        alternateName: 'Buffet QR Ordering System',
        url: SITE_URL + '/',
        applicationCategory: 'BusinessApplication',
        applicationSubCategory: 'Restaurant QR Food Ordering System',
        operatingSystem: 'Web, Android, iOS',
        inLanguage: 'en-IN',
        provider: { '@id': SITE_URL + '/#organization' },
        areaServed: { '@type': 'State', name: 'Tamil Nadu' },
        featureList: [
          'Signed table QR food ordering with no guest app download',
          'Live digital menu with categories, modifiers and instant sold-out control',
          'Real-time Kitchen Display System (KDS) with hands-free English, Tamil and Tanglish voice commands',
          'Live customer order status tracking',
          'GST-ready counter billing and combined table bills',
          'Multi-branch restaurant workspace and role-based access',
        ],
      },
    ],
  };
}

export function marketStructuredData(page: keyof typeof MARKET_PAGES) {
  const content = MARKET_PAGES[page];
  const url = SITE_URL + content.path;
  const graph: Record<string, unknown>[] = [
    {
      '@type': 'WebPage',
      '@id': url + '#webpage',
      url,
      name: content.title,
      description: content.description,
      inLanguage: 'en-IN',
      isPartOf: { '@id': SITE_URL + '/#website' },
    },
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL + '/' },
        { '@type': 'ListItem', position: 2, name: content.label, item: url },
      ],
    },
  ];
  if (content.questions.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: content.questions.map((item) => ({
        '@type': 'Question',
        name: item.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.answer,
        },
      })),
    });
  }
  return { '@context': 'https://schema.org', '@graph': graph };
}

function corePageStructuredData(meta: { path: string; title: string; description: string }) {
  const url = SITE_URL + meta.path;
  const label = CORE_LABELS[meta.path];
  if (!label) return null;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': url + '#webpage',
        url,
        name: meta.title,
        description: meta.description,
        inLanguage: 'en-IN',
        isPartOf: { '@id': SITE_URL + '/#website' },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL + '/' },
          { '@type': 'ListItem', position: 2, name: label, item: url },
        ],
      },
    ],
  };
}

export function renderHead(meta: { path: string; title: string; description: string }) {
  const url = SITE_URL + meta.path;
  const imageAlt = 'BuffetQR — Restaurant QR Food Ordering System';
  return (
    '<title>' + escape(meta.title) + '</title>' +
    '<meta name="description" content="' + escape(meta.description) + '">' +
    '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1">' +
    '<link rel="canonical" href="' + url + '">' +
    '<meta property="og:type" content="website">' +
    '<meta property="og:site_name" content="BuffetQR">' +
    '<meta property="og:locale" content="en_IN">' +
    '<meta property="og:title" content="' + escape(meta.title) + '">' +
    '<meta property="og:description" content="' + escape(meta.description) + '">' +
    '<meta property="og:url" content="' + url + '">' +
    '<meta property="og:image" content="' + DEFAULT_IMAGE + '">' +
    '<meta property="og:image:alt" content="' + escape(imageAlt) + '">' +
    '<meta name="twitter:card" content="summary_large_image">' +
    '<meta name="twitter:title" content="' + escape(meta.title) + '">' +
    '<meta name="twitter:description" content="' + escape(meta.description) + '">' +
    '<meta name="twitter:image" content="' + DEFAULT_IMAGE + '">' +
    '<meta name="twitter:image:alt" content="' + escape(imageAlt) + '">' +
    (() => {
      const market = (Object.keys(MARKET_PAGES) as (keyof typeof MARKET_PAGES)[]).find(
        (key) => MARKET_PAGES[key].path === meta.path
      );
      const data =
        meta.path === '/'
          ? structuredData()
          : market
            ? marketStructuredData(market)
            : corePageStructuredData(meta);
      return data
        ? '<script type="application/ld+json" id="page-jsonld">' +
            JSON.stringify(data).replace(/</g, '\\u003c') +
            '</script>'
        : '';
    })()
  );
}
