import './privacy.css';
import { OPEN_COOKIE_PREFERENCES } from '../../services/marketingAnalytics';

export function openCookiePreferences() {
  window.dispatchEvent(new Event(OPEN_COOKIE_PREFERENCES));
}

export function PrivacyFooterLinks() {
  return <span className="privacy-footer-links">
    <a href="/privacy">Privacy Policy</a>
    <button type="button" onClick={openCookiePreferences}>Cookie Preferences</button>
  </span>;
}
