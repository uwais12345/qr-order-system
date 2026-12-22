import { useEffect } from 'react';
import { openCookiePreferences } from './PrivacyFooterLinks';
import './privacy.css';

const contents = [
  ['cookie-preferences', 'Cookie preferences'],
  ['privacy-storage', 'Browser storage'],
  ['privacy-services', 'External services'],
  ['privacy-enquiries', 'Information you share'],
  ['privacy-contact', 'Contact us'],
] as const;

export function PrivacyPage() {
  useEffect(() => {
    if (window.location.hash === '#cookie-preferences') {
      const frame = requestAnimationFrame(() => {
        document.getElementById('cookie-preferences')?.scrollIntoView();
      });
      return () => cancelAnimationFrame(frame);
    }
  }, []);

  return <main className="privacy-page" id="privacy-top">
    <div className="privacy-hero privacy-wrap">
      <a className="privacy-back" href="/">← Back to BuffetQR</a>
      <p className="privacy-eyebrow">Your information. Your choices.</p>
      <h1>Privacy Policy</h1>
      <p className="privacy-intro">When you visit BuffetQR or contact our team, we want you to understand how your information is used and the choices available to you.</p>
      <p className="privacy-scope">This policy covers enquiries sent through our website, information stored in your browser, and the external services the website uses.</p>
    </div>
    <div className="privacy-layout privacy-wrap">
      <aside className="privacy-sidebar">
        <nav aria-label="Privacy policy sections">
          <p className="privacy-nav-label">On this page</p>
          <ol>{contents.map(([id, label]) => <li key={id}><a href={'#' + id}>{label}</a></li>)}</ol>
        </nav>
      </aside>
      <div className="privacy-content">
      <section aria-labelledby="cookie-preferences">
        <p className="privacy-section-number" aria-hidden="true">01</p>
        <h2 id="cookie-preferences" tabIndex={-1}>Cookie preferences</h2>
        <p>If you accept optional analytics, we use Google Analytics to understand how visitors use our public website and submit enquiries. You can decline these cookies or change your choice at any time.</p>
        <div className="privacy-choice">
          <div><h3>Choose what works for you</h3><p>You can review your choice or turn off optional analytics here.</p></div>
          <button type="button" className="privacy-manage" onClick={openCookiePreferences}>Manage preferences <span aria-hidden="true">↗</span></button>
        </div>
        <p>Storage needed for features you use remains available when you decline analytics. You can also clear site data in your browser settings. Doing so may sign you out or remove saved app data.</p>
      </section>
      <section aria-labelledby="privacy-storage">
        <p className="privacy-section-number" aria-hidden="true">02</p>
        <h2 id="privacy-storage" tabIndex={-1}>Browser storage</h2>
        <p>We use your browser’s local and session storage to support sign-in, guest ordering, shopping carts and app preferences. When you request a demo, the confirmation may also keep your reference number and contact details in the current browser session.</p>
        <p>Your browser may save copies of public website files and an offline page to help the site load and make some content available when your connection is interrupted.</p>
      </section>
      <section aria-labelledby="privacy-services">
        <p className="privacy-section-number" aria-hidden="true">03</p>
        <h2 id="privacy-services" tabIndex={-1}>External services</h2>
        <p>When you accept optional analytics, Google Analytics receives information about website use and may store analytics cookies in your browser. We also use Google Fonts to display the website’s typefaces.</p>
      </section>
      <section aria-labelledby="privacy-enquiries">
        <p className="privacy-section-number" aria-hidden="true">04</p>
        <h2 id="privacy-enquiries" tabIndex={-1}>Information you share</h2>
        <p>When you request a demo or send an enquiry, we use the details you provide to respond and manage your request. Please keep your message relevant to your enquiry and avoid sharing passwords, payment details or other sensitive information.</p>
      </section>
      <section className="privacy-contact-section" aria-labelledby="privacy-contact">
        <p className="privacy-section-number" aria-hidden="true">05</p>
        <h2 id="privacy-contact" tabIndex={-1}>Questions about your information?</h2>
        <p>If you have a question about this policy or information you have shared with BuffetQR, please <a href="/contact">contact our team</a>.</p>
      </section>
      <a className="privacy-top" href="#privacy-top">Back to top ↑</a>
      </div>
    </div>
  </main>;
}
