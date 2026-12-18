import { useAssistant } from './MarketingAssistant';
import { PublicPlans } from './PublicPlans';
import './about.css';

export function PricingPage() {
  const open = useAssistant();

  return (
    <main className="about-page" id="top">
      <section className="about-wrap about-hero" aria-labelledby="pricing-title">
        <div>
          <p className="about-eyebrow">Plans &amp; Pricing</p>
          <h1 id="pricing-title">Plans and pricing.</h1>
          <p className="about-intro">
            Compare available subscriptions and their included restaurant features.
          </p>
        </div>
      </section>

      <section
        className="about-wrap"
        style={{
          borderTop: '1px solid var(--about-line)',
          paddingTop: 'clamp(28px, 4.5vw, 56px)',
          paddingBottom: 'clamp(44px, 6vw, 80px)',
        }}
        aria-label="Subscription plans"
      >
        <PublicPlans onSelect={planCode => open('Book a demo', { planCode })} />
      </section>

      <section className="about-close" aria-labelledby="pricing-cta">
        <div className="about-wrap">
          <h2 id="pricing-cta">Need help choosing the right plan?</h2>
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
