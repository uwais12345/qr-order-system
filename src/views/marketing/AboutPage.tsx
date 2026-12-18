import { useAssistant } from './MarketingAssistant';
import './about.css';

const values = [
  ['Simplicity by design', 'Keep everyday tasks clear, from updating a menu to closing a bill.'],
  ['Reliability and trust', 'Build software restaurant teams can depend on through the rhythms of service.'],
  ['Restaurant-first thinking', 'Design around the people who take orders, prepare food, serve guests and settle bills.'],
  ['Continuous improvement', 'Refine the details that make the work easier, one improvement at a time.'],
];

export function AboutPage() {
  const open = useAssistant();
  return (
    <main className="about-page" id="top">
      <section className="about-wrap about-hero" aria-labelledby="about-title">
        <div>
          <p className="about-eyebrow">About BuffetQR</p>
          <h1 id="about-title">Building a better way to run restaurants.</h1>
          <p className="about-intro">
            We're building connected restaurant technology that simplifies everyday operations and helps
            businesses focus on delivering great dining experiences.
          </p>
        </div>
      </section>
      <section className="about-wrap about-row" aria-labelledby="who-title">
        <h2 id="who-title">Who we are</h2>
        <div>
          <p>BuffetQR is a restaurant technology platform bringing digital menus, QR ordering, kitchen operations, billing and restaurant management into one connected workspace.</p>
          <p>We build practical, reliable software designed around the everyday needs of restaurants.</p>
        </div>
      </section>
      <div className="about-wrap about-purpose">
        <section aria-labelledby="mission-title">
          <h2 id="mission-title">Our mission</h2>
          <p>Make restaurant technology simple, accessible and reliable for businesses of all sizes.</p>
        </section>
        <section aria-labelledby="vision-title">
          <h2 id="vision-title">Our vision</h2>
          <p>Create a connected digital experience that helps restaurants operate efficiently and deliver better customer experiences.</p>
        </section>
      </div>
      <section className="about-wrap about-row" aria-labelledby="values-title">
        <h2 id="values-title">Our values</h2>
        <dl className="about-values" data-marketing-reveal>
          {values.map(([title, description]) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{description}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="about-close" aria-labelledby="about-cta">
        <div className="about-wrap">
          <h2 id="about-cta">Let's build better restaurant experiences.</h2>
          <div className="about-actions">
            <button className="btn" type="button" onClick={() => open('Book a demo')}>Book a Demo</button>
            <button className="btn outline" type="button" onClick={() => open('Contact sales')}>Contact Sales</button>
          </div>
        </div>
      </section>
    </main>
  );
}
