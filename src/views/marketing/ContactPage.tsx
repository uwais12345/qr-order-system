import { Booking } from './SaasDesignLanding';
import './contact.css';

export function ContactPage() {
  const sales = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('type') === 'sales';
  return <main id="contact" className="contact-page">
    <div className="contact-content">
      <div className="contact-intro">
        <h1>{sales ? 'Contact sales' : 'Book a demo'}</h1>
        <p>{sales ? 'Share your details and our team will get in touch.' : 'Leave your details and we’ll contact you to arrange a walkthrough.'}</p>
      </div>
      <Booking enquiryType={sales ? 'Contact sales' : 'Book a demo'} />
    </div>
  </main>;
}
