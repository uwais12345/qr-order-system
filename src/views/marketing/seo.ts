import { MARKET_PAGES } from './marketPages';
export const SITE_URL = 'https://buffetqr.in';
export const SEO_PAGES = {
  home: { path: '/', title: 'Restaurant QR Ordering & Billing Software in India | BuffetQR', description: 'Connect QR menus, table ordering, kitchen displays and counter billing. Explore BuffetQR for restaurants and hotel dining in Tamil Nadu and across India.' },
  features: { path: '/features', title: 'Restaurant Ordering Features | BuffetQR', description: 'Explore digital menus, table ordering, kitchen displays and restaurant billing tools in BuffetQR.' },
  howItWorks: { path: '/how-it-works', title: 'How QR Ordering Works | BuffetQR', description: 'See how restaurants set up digital menus and table QR codes and receive orders in the kitchen.' },
  pricing: { path: '/pricing', title: 'Restaurant Software Plans | BuffetQR', description: 'Explore available BuffetQR subscription plans for your restaurant.' },
  about: { path: '/about', title: 'About Us | BuffetQR', description: 'Learn about BuffetQR and our approach to connected restaurant technology.' },
  contact: { path: '/contact', title: 'Contact Us | BuffetQR', description: 'Contact BuffetQR about restaurant QR ordering, software plans and demos.' },
  privacy: { path: '/privacy', title: 'Privacy Policy | BuffetQR', description: 'Read how BuffetQR uses browser storage and external services on its public website.' },
  ...MARKET_PAGES,
};
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
export function structuredData() {
  return { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Organization', '@id': SITE_URL + '/#organization', name: 'BuffetQR', url: SITE_URL + '/', logo: SITE_URL + '/mark.svg', areaServed: { '@type': 'Country', name: 'India' } },
    { '@type': 'WebSite', '@id': SITE_URL + '/#website', name: 'BuffetQR', url: SITE_URL + '/', publisher: { '@id': SITE_URL + '/#organization' } },
    { '@type': 'SoftwareApplication', name: 'BuffetQR', url: SITE_URL + '/', applicationCategory: 'BusinessApplication', operatingSystem: 'Web' },
  ] };
}
export function marketStructuredData(page: keyof typeof MARKET_PAGES) {
  const content = MARKET_PAGES[page];
  const url = SITE_URL + content.path;
  return { '@context': 'https://schema.org', '@graph': [
    { '@type': 'WebPage', '@id': url + '#webpage', url, name: content.title, description: content.description, inLanguage: 'en-IN', isPartOf: { '@id': SITE_URL + '/#website' } },
    { '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL + '/' },
      { '@type': 'ListItem', position: 2, name: content.label, item: url },
    ] },
  ] };
}
export function renderHead(meta: {path: string; title: string; description: string}) {
  const url = SITE_URL + meta.path;
  const image = SITE_URL + '/social-preview.png';
  return '<title>' + escape(meta.title) + '</title>' +
    '<meta name="description" content="' + escape(meta.description) + '">' +
    '<link rel="canonical" href="' + url + '">' +
    '<meta property="og:type" content="website"><meta property="og:site_name" content="BuffetQR">' +
    '<meta property="og:title" content="' + escape(meta.title) + '"><meta property="og:description" content="' + escape(meta.description) + '">' +
    '<meta property="og:url" content="' + url + '"><meta property="og:image" content="' + image + '">' +
    '<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="' + escape(meta.title) + '">' +
    '<meta name="twitter:description" content="' + escape(meta.description) + '"><meta name="twitter:image" content="' + image + '">' +
    (() => {
      const market = (Object.keys(MARKET_PAGES) as (keyof typeof MARKET_PAGES)[]).find(key => MARKET_PAGES[key].path === meta.path);
      const data = meta.path === '/' ? structuredData() : market ? marketStructuredData(market) : null;
      return data ? '<script type="application/ld+json" id="page-jsonld">' + JSON.stringify(data).replace(/</g, '\\u003c') + '</script>' : '';
    })();
}
