import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  clearMarketingAnalytics, CONSENT_KEY, OPEN_COOKIE_PREFERENCES, pauseMarketingAnalytics,
  readAnalyticsChoice, saveAnalyticsChoice, trackMarketingPage, type AnalyticsChoice,
} from '../../services/marketingAnalytics';
import './analyticsConsent.css';

export function MarketingAnalytics({ pathname }: { pathname: string }) {
  const [choice, setChoice] = useState<AnalyticsChoice | null>(readAnalyticsChoice);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (choice === 'accepted') trackMarketingPage(pathname);
    else pauseMarketingAnalytics();
  }, [pathname, choice]);

  useEffect(() => {
    const open = () => {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setStorageError(false);
      setPreferencesOpen(true);
    };
    const sync = (event: StorageEvent) => {
      if (event.key !== CONSENT_KEY && event.key !== null) return;
      const next = readAnalyticsChoice();
      if (next !== 'accepted') {
        clearMarketingAnalytics();
        if (document.querySelector('script[src*="googletagmanager.com/gtag/js"]')) {
          window.location.reload();
          return;
        }
      }
      setChoice(next);
    };
    window.addEventListener(OPEN_COOKIE_PREFERENCES, open);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(OPEN_COOKIE_PREFERENCES, open);
      window.removeEventListener('storage', sync);
      pauseMarketingAnalytics();
    };
  }, []);

  useEffect(() => {
    if (preferencesOpen) panel.current?.focus({ preventScroll: true });
  }, [preferencesOpen]);

  function closePreferences() {
    setPreferencesOpen(false);
    returnFocus.current?.focus({ preventScroll: true });
  }

  function select(next: AnalyticsChoice) {
    if (!saveAnalyticsChoice(next)) {
      setStorageError(true);
      if (next === 'declined') {
        clearMarketingAnalytics();
        try { localStorage.removeItem(CONSENT_KEY); } catch { /* Storage is unavailable. */ }
        setChoice('declined');
      }
      return;
    }
    if (choice === 'accepted' && next === 'declined') {
      clearMarketingAnalytics();
      window.location.reload();
      return;
    }
    setChoice(next);
    closePreferences();
    setStorageError(false);
  }

  return createPortal(
    <AnimatePresence>
      {(!choice || preferencesOpen) && <motion.section
        key="analytics-consent" ref={panel} tabIndex={-1} className="bq-consent" aria-label="Cookie preferences"
        initial={reduced ? false : { opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }} exit={reduced ? { opacity: 0 } : { opacity: 0, y: 14 }}
        transition={{ duration: reduced ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
      >
        <h2>Cookie preferences</h2>
        <p>We use optional Google Analytics cookies to understand website visits and demo enquiries. Essential storage keeps the site working.</p>
        <a href="/privacy">Privacy Policy</a>
        {choice && <p className="bq-consent-status">Current choice: {choice === 'accepted' ? 'Analytics accepted' : 'Optional analytics declined'}</p>}
        {storageError && <p role="alert">Your browser could not save this preference. Analytics will remain off.</p>}
        <div className="bq-consent-actions">
          <button type="button" className="bq-consent-accept" onClick={() => select('accepted')}>Accept all</button>
          <button type="button" className="bq-consent-decline" onClick={() => select('declined')}>Decline optional</button>
          {choice && <button type="button" className="bq-consent-close" onClick={closePreferences}>Close</button>}
        </div>
      </motion.section>}
    </AnimatePresence>, document.body
  );
}
