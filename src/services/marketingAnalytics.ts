import { MARKETING_PAGE_PATHS, SAAS_ROUTE_PATHS } from '../domain/portalRoutes';

export const GA_MEASUREMENT_ID = 'G-TZZ8L98Z8J';
export const CONSENT_KEY = 'buffetqr_analytics_consent';
const CONSENT_VERSION = 1;
export const OPEN_COOKIE_PREFERENCES = 'buffetqr:cookie-preferences';
export type AnalyticsChoice = 'accepted' | 'declined';

const publicPaths = new Set<string>([
  ...Object.values(MARKETING_PAGE_PATHS), SAAS_ROUTE_PATHS.bookDemo, SAAS_ROUTE_PATHS.bookDemoSuccess,
]);
const normalizePath = (path: string) => path.replace(/\/+$/, '') || '/';
export const isAnalyticsPublicPath = (path: string) => publicPaths.has(normalizePath(path));

export function readAnalyticsChoice(): AnalyticsChoice | null {
  try {
    const value = JSON.parse(localStorage.getItem(CONSENT_KEY) ?? 'null');
    return value?.version === CONSENT_VERSION && (value.choice === 'accepted' || value.choice === 'declined')
      ? value.choice : null;
  } catch { return null; }
}

export function saveAnalyticsChoice(choice: AnalyticsChoice): boolean {
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify({ version: CONSENT_VERSION, choice }));
    return true;
  } catch { return false; }
}

type AnalyticsWindow = Window & {
  dataLayer?: unknown[];
  [key: string]: unknown;
};
let loaded = false;
let lastPage = '';

function tag(...args: unknown[]) {
  const target = window as unknown as AnalyticsWindow;
  target.dataLayer ??= [];
  // gtag expects an arguments object in its queue.
  (function (..._args: unknown[]) { target.dataLayer!.push(arguments); })(...args);
}

export function pauseMarketingAnalytics() {
  if (typeof window === 'undefined') return;
  (window as unknown as AnalyticsWindow)['ga-disable-' + GA_MEASUREMENT_ID] = true;
  lastPage = '';
}

export function trackMarketingPage(path: string) {
  if (!isAnalyticsPublicPath(path) || readAnalyticsChoice() !== 'accepted') {
    pauseMarketingAnalytics();
    return;
  }
  const target = window as unknown as AnalyticsWindow;
  const safePath = normalizePath(path);
  const location = window.location.origin + safePath;
  target['ga-disable-' + GA_MEASUREMENT_ID] = false;
  if (!loaded) {
    tag('consent', 'default', {
      analytics_storage: 'granted', ad_storage: 'denied',
      ad_user_data: 'denied', ad_personalization: 'denied',
    });
    tag('js', new Date());
    tag('config', GA_MEASUREMENT_ID, {
      send_page_view: false, page_location: location, page_referrer: '',
      allow_google_signals: false, allow_ad_personalization_signals: false,
      cookie_flags: 'SameSite=Lax;Secure',
    });
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_MEASUREMENT_ID;
    document.head.appendChild(script);
    loaded = true;
  }
  if (lastPage !== safePath) {
    tag('event', 'page_view', { send_to: GA_MEASUREMENT_ID, page_location: location, page_referrer: '' });
    lastPage = safePath;
  }
}

export function clearMarketingAnalytics() {
  pauseMarketingAnalytics();
  const names = ['_ga', '_ga_' + GA_MEASUREMENT_ID.slice(2)];
  const hostParts = window.location.hostname.split('.');
  const domains = [''];
  for (let i = 0; i < hostParts.length - 1; i++) domains.push('.' + hostParts.slice(i).join('.'));
  for (const name of names) for (const domain of domains) {
    document.cookie = name + '=; Max-Age=0; Path=/; SameSite=Lax' + (domain ? '; Domain=' + domain : '');
  }
}

export function reportMarketingLead() {
  if (!loaded || (window as unknown as AnalyticsWindow)['ga-disable-' + GA_MEASUREMENT_ID] ||
    readAnalyticsChoice() !== 'accepted' || !isAnalyticsPublicPath(window.location.pathname)) return;
  tag('event', 'generate_lead', {
    send_to: GA_MEASUREMENT_ID, page_location: window.location.origin + normalizePath(window.location.pathname),
    page_referrer: '',
  });
}
