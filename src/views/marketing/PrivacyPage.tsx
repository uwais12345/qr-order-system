import { useEffect } from 'react';
import { openCookiePreferences } from './PrivacyFooterLinks';
import './privacy.css';

export function PrivacyPage() {
  useEffect(() => {
    if (window.location.hash === '#cookie-preferences') {
      const frame = requestAnimationFrame(() => {
        document.getElementById('cookie-preferences')?.scrollIntoView();
      });
      return () => cancelAnimationFrame(frame);
    }
  }, []);

  return <main className="privacy-page">
    <div className="privacy-content">
      <p className="privacy-eyebrow">BuffetQR</p>
      <h1>Privacy Policy</h1>
      <p>This page explains how the BuffetQR website uses browser storage and external services.</p>
      <section aria-labelledby="cookie-preferences">
        <h2 id="cookie-preferences" tabIndex={-1}>Cookie Preferences</h2>
        <p>Optional Google Analytics measures public website visits and enquiries when you accept. You can change or withdraw your choice at any time.</p>
        <button type="button" className="privacy-manage" onClick={openCookiePreferences}>Manage cookie preferences</button>
        <p>Functional storage remains available for features you use. Your browser settings can also clear site data, which may sign you out or remove saved app data.</p>
      </section>
      <section aria-labelledby="privacy-storage">
        <h2 id="privacy-storage">Browser storage</h2>
        <p>BuffetQR uses local and session storage for functions such as sign-in sessions, guest ordering, carts and app preferences. A demo request confirmation may keep its reference and contact details in the current browser session.</p>
        <p>The service worker can cache public website assets and an offline page to support loading and offline access.</p>
      </section>
      <section aria-labelledby="privacy-services">
        <h2 id="privacy-services">External services</h2>
        <p>With your permission, Google Analytics receives website usage data and may set analytics cookies. The website also loads typefaces from Google Fonts. Payment checkout, when used in the ordering experience, can connect to Razorpay.</p>
      </section>
      <section aria-labelledby="privacy-enquiries">
        <h2 id="privacy-enquiries">Information you submit</h2>
        <p>When you send a demo request or enquiry, the details you provide are used to respond to and manage that request. Avoid including sensitive information in free-text messages.</p>
      </section>
      <section aria-labelledby="privacy-contact">
        <h2 id="privacy-contact">Questions</h2>
        <p>For questions about information submitted to BuffetQR, visit our <a href="/contact">contact page</a>.</p>
      </section>
    </div>
  </main>;
}
