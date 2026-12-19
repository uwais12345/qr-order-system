import { useAssistant } from './MarketingAssistant';
import './about.css';

const FEATURES_LIST = [
  {
    title: 'Secure table QR ordering',
    description:
      'Every table gets its own signed QR code. Guests scan, browse your live menu and order straight from their phone — no app download required.',
  },
  {
    title: 'Live digital menu',
    description:
      'Organize categories, photos, veg markers, add-ons and portion choices. Mark dishes sold out in one tap and guests see it immediately.',
  },
  {
    title: 'Kitchen display system',
    description:
      'Orders land on the kitchen screen in real time with prep timers and status updates — including hands-free voice commands.',
  },
  {
    title: 'Real-time order tracking',
    description:
      'Accept, prepare, mark ready and serve. Guests follow their order status live and receive updates as their meal progresses.',
  },
  {
    title: 'Billing & GST-ready taxes',
    description:
      'Automatic CGST/SGST calculation, cashier settlement, combined table billing and itemised bills. Accept Pay at Counter or online payments.',
  },
  {
    title: 'Reports & insights',
    description:
      'Track daily, weekly and monthly revenue, best-selling dishes and table activity at a glance to plan staffing and menus.',
  },
  {
    title: 'Multi-branch management',
    description:
      'Manage branches, tables and staff roles (owner and kitchen) from one secure, tenant-isolated restaurant workspace.',
  },
  {
    title: 'Secure by design',
    description:
      'Strict tenant isolation, Argon2-hashed credentials, signed QR tokens and verified payment flows protect your restaurant and guests.',
  },
];

export function FeaturesPage() {
  const open = useAssistant();

  return (
    <main className="about-page" id="top">
      <section className="about-wrap about-hero" aria-labelledby="features-title">
        <div>
          <p className="about-eyebrow">Platform Features</p>
          <h1 id="features-title">Everything you need to run your restaurant.</h1>
          <p className="about-intro">
            One connected platform for ordering, kitchen operations, billing and restaurant management.
          </p>
        </div>
      </section>

      <div className="about-wrap features-editorial" aria-label="Core capabilities">
        {FEATURES_LIST.map(({ title, description }, index) => (
          <section
            key={title}
            className="feature-text-block"
            
            
            
             data-marketing-reveal
          >
            <h2>{title}</h2>
            <p>{description}</p>
          </section>
        ))}
      </div>

      <section className="about-close" aria-labelledby="features-cta">
        <div className="about-wrap">
          <h2 id="features-cta">Ready to see BuffetQR in action?</h2>
          <div className="about-actions">
            <button className="btn" type="button" onClick={() => open('Book a demo')}>
              Book a Demo
            </button>
            <button className="btn outline" type="button" onClick={() => open('Contact sales')}>
              Contact Sales
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
