import { MARKET_PAGES, type MarketPage as MarketPageKey } from './marketPages';
import { useAssistant } from './MarketingAssistant';
import './about.css';
import './marketPage.css';

export function MarketPage({ page }: { page: MarketPageKey }) {
  const content = MARKET_PAGES[page];
  const open = useAssistant();
  return <main className="about-page market-page">
    <section className="about-wrap about-hero" aria-labelledby="market-title">
      <nav className="market-breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">/</span><span>{content.label}</span></nav>
      <div>
        <p className="about-eyebrow">{content.label}</p>
        <h1 id="market-title">{content.heading}</h1>
        <p className="about-intro">{content.intro}</p>
      </div>
    </section>
    <div className="about-wrap market-sections">
      {content.sections.map(section => <section key={section.heading}>
        <h2>{section.heading}</h2><p>{section.text}</p>
      </section>)}
      <section aria-labelledby="market-questions"><h2 id="market-questions">Questions before your demo</h2>
        {content.questions.map(item => <details key={item.question}><summary>{item.question}</summary><p>{item.answer}</p></details>)}
      </section>
      <nav className="market-related" aria-label="Related guides"><h2>Explore ordering for your venue</h2>
        <ul>{Object.entries(MARKET_PAGES).filter(([key]) => key !== page).map(([key, item]) => <li key={key}><a href={item.path}>{item.label}</a></li>)}</ul>
        <p><a href="/features">Compare features</a> · <a href="/pricing">View plans</a> · <a href="/how-it-works">See how ordering works</a></p>
      </nav>
    </div>
    <section className="about-close"><div className="about-wrap">
      <h2>See how your venue would use BuffetQR</h2>
      <p>Share your location, menu and service requirements with our team.</p>
      <div className="about-actions"><button className="btn" onClick={() => open('Book a demo')}>Book a demo</button><button className="btn outline" onClick={() => open('Contact sales')}>Contact sales</button></div>
    </div></section>
  </main>;
}
