import { OrderingSteps } from './OrderingSteps';
import { useAssistant } from './MarketingAssistant';
import './about.css';
import './howItWorks.css';

const questions = [
  ['Do guests need to install an app?', 'No. Guests scan a table QR code and open the menu in their phone’s browser to browse dishes and place an order.'],
  ['How are bills settled?', 'The cashier reviews the bill and records settlement at the counter. BuffetQR currently supports offline settlement and manual subscription billing.'],
  ['What should we prepare for a demo?', 'Bring a sample menu, your table list and the roles of your kitchen and cashier staff. Check the devices and internet connection you plan to use in your restaurant.'],
] as const;

export function HowItWorksPage() {
  const open = useAssistant();
  return <main className="about-page how-page" id="top">
    <section className="about-wrap about-hero" aria-labelledby="how-page-title">
      <div>
        <p className="about-eyebrow">How it works</p>
        <h1 id="how-page-title">From your menu to your first order.</h1>
        <p className="about-intro">Set up your menu, give every table a QR code, and bring guest orders into the kitchen and cashier workflow.</p>
      </div>
    </section>
    <OrderingSteps />
    <section className="about-wrap how-prepare" aria-labelledby="how-prepare-title">
      <div><p className="about-eyebrow">Before your first service</p><h2 id="how-prepare-title">Start with a simple pilot.</h2></div>
      <div className="how-prepare-grid">
        <div><h3>Bring your menu</h3><p>Add categories, prices, photos and the options guests can choose. Check availability before opening orders.</p></div>
        <div><h3>Set up your team</h3><p>Choose the devices your kitchen and cashier will use. Check the venue’s internet connection and where each QR code will sit.</p></div>
        <div><h3>Try a complete order</h3><p>Scan, order, prepare and settle a test bill with your team. Review each step before bringing more tables into the pilot.</p></div>
      </div>
    </section>
    <section className="about-wrap how-questions" aria-labelledby="how-questions-title">
      <h2 id="how-questions-title">A few things you might be wondering</h2>
      {questions.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
    </section>
    <section className="about-close" aria-labelledby="how-cta-title"><div className="about-wrap">
      <h2 id="how-cta-title">See it with your restaurant in mind.</h2>
      <p>Walk through the ordering process with our team and discuss what your venue needs.</p>
      <div className="about-actions"><button className="btn" type="button" onClick={() => open('Book a demo')}>Book a demo</button><a className="btn outline" href="/features">Explore features</a></div>
    </div></section>
  </main>;
}
