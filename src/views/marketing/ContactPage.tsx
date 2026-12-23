import { Booking } from './SaasDesignLanding';
import './contact.css';
import { marketingOnly } from '../../config/frontendMode';
import { useAssistant } from './MarketingAssistant';

export function ContactPage() {
  const openAssistant = useAssistant();
  const type = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('type');
  const sales = type === 'sales';
  const support = type === 'support';
  return <main id="contact" className="contact-page">
    <div className="contact-content">
      <div className="contact-intro">
        <h1>{support ? 'Contact support' : sales ? 'Contact sales' : 'Book a demo'}</h1>
        {!marketingOnly && <p>{sales ? 'Share your details and our team will get in touch.' : 'Leave your details and we’ll contact you to arrange a walkthrough.'}</p>}
      </div>
      {marketingOnly
        ? <p role="status">Online enquiries are temporarily unavailable. Please check back later.</p>
        : support
          ? <button type="button" className="btn" onClick={() => openAssistant('Get support')}>Continue to support</button>
          : <Booking enquiryType={sales ? 'Contact sales' : 'Book a demo'} />}
    </div>
  </main>;
}
