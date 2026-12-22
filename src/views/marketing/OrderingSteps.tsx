import { marketingImages } from './marketingImages';
import './orderingSteps.css';

const steps = [
  {
    title: 'Set up your BuffetQR digital menu.',
    description: 'Organize categories, add dish modifiers, and keep live stock synced so guests always see an app-like mobile menu.',
    image: marketingImages.menuStep1,
    alt: 'BuffetQR Menu Management showing dishes and categories',
    productPreview: true,
    width: 1400, height: 788,
  },
  {
    title: 'Generate and print your table QR codes.',
    description: 'Each QR code is uniquely mapped to one of your dining tables, counters, or ordering locations.',
    image: marketingImages.qrStep2,
    alt: 'BuffetQR QR Code Management with a table QR preview',
    productPreview: true,
    width: 1400, height: 794,
  },
  {
    title: 'Diners scan QR codes to open your ordering page.',
    description: 'Guests can browse, customize dishes, add notes, and place orders immediately from their phone.',
    image: marketingImages.qrcodescan,
    alt: 'A guest scanning a restaurant table QR code with a phone',
    width: 1600, height: 900,
  },
  {
    title: 'Orders go live to your Kitchen Display (KDS) & Cashier.',
    description: 'Your kitchen team prepares orders in real time with touch or voice commands, and cashiers settle single or combined table bills.',
    image: marketingImages.kdsStep4,
    alt: 'BuffetQR Kitchen Display with orders in preparation and ready states',
    width: 1918, height: 1078,
  },
];

export function OrderingSteps() {
  return <section className="wrap ordering-steps" id="product" aria-labelledby="ordering-steps-title">
    <h2 id="ordering-steps-title" data-marketing-reveal>How QR code ordering works</h2>
    <div className="ordering-steps-grid">
      {steps.map((step, index) => <article className="ordering-step" key={step.title}
        data-marketing-reveal style={{ '--step-delay': (index % 2) * 90 + 'ms' } as React.CSSProperties}>
        <div className={`ordering-step-visual${step.productPreview ? ' ordering-step-visual--product' : ''}`}>
          <img {...step.image} alt={step.alt} width={step.width} height={step.height}
            loading="lazy" fetchPriority={index === 0 ? "auto" : "low"} decoding="async" />
        </div>
        <div className="ordering-step-copy">
          <p className="ordering-step-label">Step {String(index + 1).padStart(2, '0')}</p>
          <h3><span className="ordering-step-desktop-prefix">Step {index + 1}: </span>{step.title}</h3>
          <p className="ordering-step-description">{step.description}</p>
        </div>
      </article>)}
    </div>
  </section>;
}
