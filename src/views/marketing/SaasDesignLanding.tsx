import { marketingImages } from './marketingImages';
import tourPoster from './images/tour-poster-1280.webp';
import type { ReactNode } from 'react';
import { marketingOnly } from '../../config/frontendMode';
import { useAssistant } from './MarketingAssistant';
import { enquiries, fields, validateEnquiry, type Enquiry } from './assistant';
import { ApiError, serveqrApi } from '../../services/apiClient';
import { resolvePublicDemoQr } from './publicDemoQr';
import { reportMarketingLead } from '../../services/marketingAnalytics';
import { createRequestId } from '../../utils/requestId';
import { PublicPlans } from './PublicPlans';
import { LANDING_FAQ } from './marketingContent';
import { useState, useRef, useEffect, useLayoutEffect } from "react";

import { MotionConfig, motion, AnimatePresence, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  Play,
  X,
  Check,
  ChefHat,
  ScanLine,
  Smartphone,
  ReceiptText,
  Mic,
  Plus,
  Layers,
  ChartColumn,
  MonitorSmartphone,
  Search,
  UtensilsCrossed,
  LayoutGrid,
  ShoppingBag,
  ClipboardList,
  SlidersHorizontal,
  MoreVertical,
} from "lucide-react";
import { UseCasesSection } from "./MarketingSections";
import { OrderingSteps } from "./OrderingSteps";
import { isSubPageRoute, landingDestination } from './marketingNavigation';
import { PrivacyFooterLinks } from "./PrivacyFooterLinks";
import { QrCodeDisplay } from "../../components/QrCodeDisplay";
import "./saasDesignBase.css";
import "./saasDesign.css";

const EASE = [0.22, 1, 0.36, 1] as const;
const VIEWPORT = { once: true, amount: 0.16 } as const;
const PRODUCT_TOUR_URL = "/tour.mp4?v=workflow-1";

const steps = [
  [
    "Scan the table QR",
    "Guests open a menu linked to their table in their browser. No account or app download required.",
  ],
  [
    "Customize & order",
    "Guests check availability, choose extras and send their order straight to the kitchen.",
  ],
  [
    "Cook with live tickets",
    "Chefs see new tickets instantly and update their status by touch or voice.",
  ],
  [
    "Serve & settle",
    "Settle one table or combine several. Accept UPI or card payments and download a GST invoice.",
  ],
];
const features = [
  [
    "Instant mobile QR menu",
    "Update stock as dishes sell out. Guests can filter vegetarian and non-vegetarian dishes, pick extras and track their order.",
  ],
  [
    "Real-time kitchen display",
    "Replace handwritten slips with live tickets. Move orders from pending to ready with voice commands in English, Tamil or Tanglish.",
  ],
  [
    "One bill across tables",
    "Split or merge table bills, calculate GST and settle bills at the counter.",
  ],
  [
    "Offline-ready service",
    "Install the PWA on a phone, tablet or laptop. During a Wi-Fi drop, it retries the connection every 2.5 seconds.",
  ],
  [
    "Multi-outlet control",
    "Manage branches and staff permissions from a super admin console while keeping each restaurant’s data separate.",
  ],
  [
    "Live analytics & reports",
    "Track sales, compare outlet performance and spot your most popular dishes during service.",
  ],
];

const logo = (
  <a className="logo" href="#top">
    <img className="brand-wordmark" src="/images/buffetqr-logo.svg" width="160" height="34" alt="BuffetQR" />
  </a>
);
function CallbackForm() {
  const open = useAssistant();
  if (marketingOnly) return <p role="status">Online enquiries are temporarily unavailable.</p>;
  return (
    <form className="quick" onSubmit={event => {
      event.preventDefault();
      const contact = String(new FormData(event.currentTarget).get("contact")).trim();
      open("Book a demo", contact.includes("@") ? { email: contact } : { phone: contact });
      event.currentTarget.reset();
    }}>
      <label>
        <input name="contact" aria-label="Work email or WhatsApp" required maxLength={160}
          placeholder="Enter work email or WhatsApp"
          pattern="[^\s@]+@[^\s@]+\.[^\s@]+|\+?(?: *[0-9]){8,15}" />
      </label>
      <button className="btn">Continue in chat <ArrowRight size={17} /></button>
    </form>
  );
}

const demoFields = [
  ["name", "Name", "name"],
  ["restaurant", "Restaurant name", "organization"],
  ["phone", "Phone / WhatsApp", "tel"],
  ["email", "Email address", "email"],
] as const;

export function Booking({ enquiryType = "Book a demo" }: { enquiryType?: "Book a demo" | "Contact sales" }) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [reference, setReference] = useState("");
  const request = useRef<{ signature: string; id: string } | null>(null);
  const content = useRef<HTMLDivElement>(null);
  const previousHeight = useRef(0);
  const reducedMotion = useReducedMotion();

  return (
    <form className={reference ? "demo-booking-sent" : undefined} aria-busy={sending} onSubmit={async event => {
      event.preventDefault();
      if (sending || reference) return;
      const form = event.currentTarget;
      const data = new FormData(form);
      const value = (key: string) => String(data.get(key) ?? "").trim();
      const draft: Enquiry = {
        type: enquiryType, name: value("name"), restaurant: value("restaurant"),
        phone: value("phone"), email: value("email"), message: value("message"),
      };
      const errors = validateEnquiry(draft);
      for (const [key] of demoFields) {
        if (errors[key]) {
          setError(errors[key]);
          (form.elements.namedItem(key) as HTMLInputElement).focus();
          return;
        }
      }

      setError("");
      setSending(true);
      try {
        // Retry an unchanged request with the same ID if the response was lost.
        const signature = JSON.stringify(draft);
        if (request.current?.signature !== signature) {
          request.current = { signature, id: createRequestId() };
        }
        const result = await enquiries.submit(draft, request.current.id);
        if (!result.reference) throw new Error("Missing reference");
        request.current = null;
        previousHeight.current = content.current?.getBoundingClientRect().height ?? 0;
        setReference(result.reference);
      } catch (err) {
        const status = err instanceof ApiError ? err.statusCode : 0;
        setError(status === 429 ? "Too many requests. Please wait before trying again."
          : status === 400 ? "Please check your contact details and try again."
          : "We couldn’t confirm your request. Your details are still here. Please try again later.");
        return;
      } finally {
        setSending(false);
      }
      reportMarketingLead();
    }}>
      {reference ? (
        <motion.div
          initial={reducedMotion ? false : { opacity: 0.75 }}
          animate={{ opacity: 1 }}
          transition={{ duration: reducedMotion ? 0 : 0.35, ease: [0.22, 1, 0.36, 1] }}
          style={{ overflow: "hidden", minHeight: previousHeight.current }}
        >
          <div className="demo-confirmation" role="status">
            <h3>{enquiryType === "Book a demo" ? "Demo request received" : "Enquiry received"}</h3>
            <p>{enquiryType === "Book a demo" ? "Our team will contact you to arrange a demo. Your appointment is not yet confirmed." : "Thank you. Our sales team will contact you using the details provided."}</p>
            <p className="demo-confirmation-reference" title={reference}>Reference: {reference.replace(/^BQ-/i, "").slice(0, 8).toUpperCase()}</p>
            <a href="/" className="demo-confirmation-home">Back to home</a>
          </div>
        </motion.div>
      ) : (
        <div className="demo-form-fields" ref={content}>
          {demoFields.map(([key, label, autoComplete]) => (
            <label key={key}>
              {label}
              <input name={key} type={fields[key].input} autoComplete={autoComplete}
                required maxLength={fields[key].max} readOnly={sending}
                placeholder={key === "phone" ? "+91 98765 43210" : undefined} />
            </label>
          ))}
          {enquiryType === "Contact sales" && <label>Message (optional)<textarea name="message" rows={4} maxLength={2000} readOnly={sending} /></label>}
          <button type="submit" className="btn" aria-disabled={sending} aria-busy={sending}>
            {sending ? "Sending…" : enquiryType === "Book a demo" ? "Send demo request" : "Send enquiry"} <ArrowRight size={17} />
          </button>
          <small className="demo-form-status" role="status" aria-live="polite" aria-atomic="true">
            {error || (sending ? "Sending your request. This may take a minute while our service wakes up." : "")}
          </small>
          <small>{enquiryType === "Book a demo" ? "We’ll use your details to arrange your demo." : "We’ll use your details to respond to your enquiry."} <a href="/privacy"><u>Privacy Policy</u></a></small>
        </div>
      )}
    </form>
  );
}
function Preview() {
  const [url, setUrl] = useState("");
  const [demoLoading, setDemoLoading] = useState(true);
  useEffect(() => {
    if (window.location.origin !== 'https://buffetqr.in') {
      setDemoLoading(false);
      return;
    }
    let active = true;
    void serveqrApi.guest.getDemoQrs().then((data) => {
      if (active) setUrl(resolvePublicDemoQr(window.location.origin, data.restaurants) ?? "");
    }).catch(() => {
      if (active) setUrl("");
    }).finally(() => { if (active) setDemoLoading(false); });
    return () => { active = false; };
  }, []);

  const [step, go] = useState(0),
    [extra, add] = useState(false),
    [status, update] = useState(0),
    [merge, join] = useState(false),
    [paid, pay] = useState(false);
  const sum = 349 + (extra ? 50 : 0) + (merge ? 250 : 0);
  const bill =
    "Table 08   ₹" +
    (349 + (extra ? 50 : 0)) +
    (merge ? "\nTable 09   ₹250" : "") +
    "\nGST (5%)   ₹" +
    (sum * 0.05).toFixed(2) +
    "\nTotal   ₹" +
    (sum * 1.05).toFixed(2);
  const stage = ["Pending", "Preparing", "Ready"][status];
  return (
    <div id="try" className="workflow">
      <div>
        {steps.map(([title, desc], i) => (
          <button
            className="step"
            key={title}
            aria-pressed={step === i}
            onClick={() => {
              go(i);
              if (matchMedia("(max-width:767px)").matches)
                requestAnimationFrame(() =>
                  document
                    .querySelector(".canvas")
                    ?.scrollIntoView({ block: "nearest" }),
                );
            }}
          >
            <b>0{i + 1}</b>
            <span>
              {title}
              <AnimatePresence initial={false}>
                {step === i && (
                  <motion.p
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.28, ease: EASE }}
                    style={{ overflow: "hidden" }}
                  >
                    {desc}
                  </motion.p>
                )}
              </AnimatePresence>
            </span>
          </button>
        ))}
      </div>
      <div className="canvas">
        <div className="panel">
          <div className="tabs">
            {["QR Menu", "Kitchen", "Billing"].map((s, i) => (
              <button
                key={s}
                aria-pressed={Math.max(0, step - 1) === i}
                onClick={() => go(i + 1)}
              >
                {s}
              </button>
            ))}
          </div>
          <div className="inside" aria-live="polite">
            <AnimatePresence mode="wait">
              <motion.div
                key={step}
                initial={{ opacity: 0, y: 10, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.985 }}
                transition={{ duration: 0.26, ease: EASE }}
                className="contents-anim"
              >
                <strong>
                  {
                    [
                      "XYZ Hotel test demo",
                      "The Olive Kitchen",
                      "Kitchen display",
                      "Cashier",
                    ][step]
                  }
                </strong>
                {step === 0 ? (
                  <div className="grid justify-items-center gap-4">
                    {url ? (
                      <>
                        <QrCodeDisplay value={url} alt="Scan the XYZ Hotel test menu" size={136} />
                        <span>Scan to try the XYZ Hotel test menu</span>
                        <small>Demo orders appear in the test restaurant dashboard.</small>
                        <a href={url}>Open test menu →</a>
                      </>
                    ) : <span role="status">{demoLoading ? 'Loading demo QR…' : 'Demo QR is temporarily unavailable.'}</span>}
                    <button onClick={() => go(1)}>Explore interactive preview →</button>
                  </div>
                ) : step === 1 ? (
                  <>
                    <span>Table 08 · In stock</span>
                    <b>Chicken Bowl · ₹349</b>
                    <label>
                      <input
                        type="checkbox"
                        checked={extra}
                        disabled={paid}
                        onChange={() => add(!extra)}
                      />{" "}
                      Extra chicken + ₹50
                    </label>
                    <small>Order status · {paid ? "Paid" : stage}</small>
                    <button
                      onClick={() => {
                        update(0);
                        pay(false);
                        join(false);
                        go(2);
                      }}
                    >
                      Place sample order · ₹{extra ? 399 : 349}
                    </button>
                  </>
                ) : step === 2 ? (
                  <>
                    <small className="flex gap-2">
                      <Mic size={16} /> English · Tamil · Tanglish
                    </small>
                    <b>Table 08 · {stage}</b>
                    <span>
                      1 × Chicken Bowl {extra ? " + extra chicken" : ""}
                    </span>
                    <span>Table 09 · Preparing · 1 × Pasta</span>
                    <button
                      onClick={() => (status < 2 ? update(status + 1) : go(3))}
                    >
                      {["Start preparing", "Mark ready", "Open bill"][status]}
                    </button>
                  </>
                ) : (
                  <>
                    <label>
                      <input
                        type="checkbox"
                        disabled={paid}
                        checked={merge}
                        onChange={() => join(!merge)}
                      />{" "}
                      Combine with Table 09
                    </label>
                    <pre>{bill}</pre>
                    {paid ? (
                      <a
                        download="sample-invoice.txt"
                        href={
                          "data:text/plain;charset=utf-8," +
                          encodeURIComponent(
                            "BuffetQR sample invoice · Paid via UPI\n" + bill,
                          )
                        }
                      >
                        Paid · Download sample invoice ↓
                      </a>
                    ) : (
                      <button onClick={() => pay(true)}>
                        Pay at counter
                      </button>
                    )}
                  </>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </div>
  );
}
export const pages: Record<string, string[]> = {
  "": [
    "Home",
    "BuffetQR — Restaurant ordering, KDS and billing",
    "Take direct QR orders, manage kitchen tickets and settle tables.",
  ],
  product: [
    "Product",
    "One order, from table to till",
    "Explore the tools your guests, kitchen team and cashiers use during a shift.",
  ],
  features: [
    "Features",
    "Everything you need to run your restaurant.",
    "One connected platform for ordering, kitchen operations, billing and restaurant management.",
  ],
  demo: [
    "Demo",
    "Run a sample service",
    "Try each role at Table 08. All orders and payments here are simulated.",
  ],
  pricing: [
    "Pricing",
    "Plans and pricing",
    "Compare available monthly and annual subscriptions.",
  ],
  company: [
    "Company",
    "More time for hospitality",
    "BuffetQR builds software for the people taking orders, preparing food and serving guests.",
  ],
  faqs: [
    "FAQs",
    "Questions about BuffetQR",
    "Find out what you need to get started and how the platform works during service.",
  ],
  contact: [
    "Contact",
    "Book a free demo",
    "Tell us about your restaurant and we’ll plan a walkthrough for your team.",
  ],
};
function Story({ onNavigate }: { onNavigate?: (path: string) => void }) {
  return (
    <section
      className="wrap split story"
      
      
      
       data-marketing-reveal
    >
      <img
        {...marketingImages.restaurantInteriorPhoto}
        width={1400} height={934} decoding="async"
        loading="lazy"
        alt="Empty restaurant dining area with set tables"
      />
      <div>
        <small>Our company</small>
        <h2>Built around the people behind every plate.</h2>
        <p>
          We build tools that make direct ordering easier for guests and keep
          the kitchen and counter in sync.
        </p>
        <a className="more" href="/about" onClick={event => navigateLink(event, onNavigate)}>
          About BuffetQR <ArrowRight />
        </a>
      </div>
    </section>
  );
}

function Showcase() {
  const [tab, select] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => {
      select((t) => (t + 1) % 4);
    }, 1500);
    return () => window.clearInterval(id);
  }, [tab]);
  return (
    <section
      className="soft suite"
      
      
      
       data-marketing-reveal
    >
      <div className="wrap">
        <h2>One platform for the whole team</h2>
        <div className="switch">
          {["QR ordering", "Kitchen display", "Billing", "Analytics"].map(
            (t, i) => (
              <button
                key={t}
                aria-pressed={i === tab}
                onClick={() => select(i)}
              >
                {t}
              </button>
            ),
          )}
        </div>
        <div className="split showcase">
          <AnimatePresence mode="wait">
            <motion.div
              key={tab}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            >
              <small>0{tab + 1} / 04</small>
              <h3>
                {
                  [
                    "Give guests control of their order.",
                    "Keep every ticket in sight.",
                    "Bring two tables onto one bill.",
                    "Know what’s selling.",
                  ][tab]
                }
              </h3>
              <p>{features[[0, 1, 2, 5][tab]][1]}</p>
              <a href="#demo" className="more">
                Try the demo <ArrowRight />
              </a>
            </motion.div>
          </AnimatePresence>
          <div className="desk">
            <div className="screen">
              <div className="flex gap-2 items-center border-b border-gray-200 pb-4">
                <img width="22" height="22" src="/mark.svg" alt="" />
                <b>BuffetQR</b>
                <small className="ml-auto">Sample data</small>
              </div>
              <AnimatePresence mode="wait">
                <motion.div
                  key={tab}
                  initial={{ opacity: 0, y: 12, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -10, scale: 0.985 }}
                  transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                >
                <h4>
                  {
                    [
                      "Table 08 · Menu",
                      "Kitchen display",
                      "Table 08 + 09",
                      "Sales by day",
                    ][tab]
                  }
                </h4>
                {tab === 1 ? (
                  <div className="tickets">
                    {["Pending", "Preparing", "Ready"].map((v, i) => (
                      <div key={v}>
                        <strong>{v}</strong>
                        <b>Table 0{8 - i}</b>
                        <span>
                          {["Chicken Bowl", "Pasta", "Masala dosa"][i]}
                        </span>
                        <span>
                          {["Iced tea", "Lime soda", "Filter coffee"][i]}
                        </span>
                        <em>0{i * 2 + 1}:24</em>
                      </div>
                    ))}
                  </div>
                ) : tab === 3 ? (
                  <div className="chart">
                    {[42, 55, 36, 51, 74, 95, 86].map((v, i) => (
                      <div key={i}>
                        <b style={{ height: v + "%" }} />
                        {"MTWTFSS"[i]}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div>
                    {(tab === 0
                      ? ["Chicken Bowl", "Pasta", "Masala dosa", "Iced tea"]
                      : ["Table 08", "Table 09", "GST (5%)", "Total"]
                    ).map((t, i) => (
                      <div className="row" key={t}>
                        {t}
                        <b>
                          ₹
                          {
                            (tab === 0
                              ? [349, 250, 130, 90]
                              : [349, 250, "29.95", "628.95"])[i]
                          }
                        </b>
                      </div>
                    ))}
                  </div>
                )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
function Calculator() {
  const [sales, set] = useState(150000),
    [fee, rate] = useState(12);
  return (
    <section
      className="soft"
      
      
      
       data-marketing-reveal
    >
      <div className="wrap split">
        <div>
          <h2>What does commission cost you?</h2>
          <p>
            Estimate your current monthly order fees before subscription costs
            or payment processing.
          </p>
        </div>
        <div className="calc">
          <label>
            Monthly order value · ₹{sales.toLocaleString("en-IN")}
            <input
              type="range"
              min="10000"
              max="1000000"
              step="5000"
              value={sales}
              onChange={(e) => set(+e.target.value)}
            />
          </label>
          <label>
            Current commission · {fee}%
            <input
              type="range"
              min="0"
              max="30"
              value={fee}
              onChange={(e) => rate(+e.target.value)}
            />
          </label>
          <output>
            ₹{((sales * fee) / 100).toLocaleString("en-IN")} / month
          </output>
          <p>BuffetQR order commission · ₹0</p>
        </div>
      </div>
    </section>
  );
}

const heroMenu = [
  {
    name: "Peri peri chicken Mandi",
    price: 899,
    time: "15 min",
    veg: false,
    cat: "Mandhi",
    desc: "Flavourfull delicious taste and Enjoy Your Food",
    img: marketingImages.foodMandi,
  },
  {
    name: "Royal Dum Chicken Biryani",
    price: 320,
    time: "15 min",
    veg: false,
    cat: "Biryani & Rice",
    desc: "Slow-cooked aromatic basmati rice layered with tender marinated spiced...",
    img: marketingImages.foodBiryani,
  },
  {
    name: "Amritsari Paneer Tikka",
    price: 260,
    time: "15 min",
    veg: true,
    cat: "Starters",
    desc: "Cubes of fresh cottage cheese marinated in hung curd and carom seeds...",
    img: marketingImages.foodPaneer,
  },
];

function PhoneMockup() {
  const [cat, setCat] = useState("All");
  const [diet, setDiet] = useState("All");
  const [cart, setCart] = useState(0);
  const items = heroMenu.filter(
    (m) =>
      (cat === "All" || m.cat === cat) &&
      (diet === "All" || (diet === "Veg" ? m.veg : !m.veg)),
  );
  return (
    <div className="phone-ui" aria-label="BuffetQR mobile ordering preview">
      <div className="phone-top">
        <div className="phone-brand">
          <span className="phone-logo">GRILL</span>
          <div>
            <b>ABC Restaurant</b>
            <small>Sample menu</small>
          </div>
        </div>
        <div className="phone-meta">
          <MoreVertical size={13} />
          <span className="phone-table">Table T01</span>
        </div>
      </div>
      <div className="phone-search">
        <Search size={12} />
        <span>Search for &ldquo;Amritsari Paneer Tikka&rdquo;</span>
      </div>
      <div className="phone-cats">
        {["All", "Mandhi", "Biryani & Rice", "Starters"].map((c) => (
          <button
            key={c}
            type="button"
            className={cat === c ? "active" : ""}
            onClick={() => setCat(c)}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="phone-diet">
        {["All", "Veg", "Non-Veg"].map((d) => (
          <button
            key={d}
            type="button"
            className={diet === d ? "active" : ""}
            onClick={() => setDiet(d)}
          >
            {d}
          </button>
        ))}
      </div>
      <div className="phone-list">
        {items.map((m) => (
          <div className="phone-card" key={m.name}>
            <div className="phone-card-info">
              <span className={"diet-dot " + (m.veg ? "veg" : "nonveg")} />
              <b>{m.name}</b>
              <small>
                ₹{m.price} · {m.time}
              </small>
              <p>{m.desc}</p>
              <span className="phone-cust">
                <SlidersHorizontal size={9} /> Customise
              </span>
            </div>
            <div className="phone-card-media">
              <img className="phone-thumb" {...m.img} width={64} height={44} loading="eager" alt={m.name} />
              <button
                type="button"
                className="phone-add"
                onClick={() => setCart((n) => n + 1)}
              >
                + Add
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="phone-nav">
        <span className="active">
          <UtensilsCrossed size={13} />
          Menu
        </span>
        <span>
          <LayoutGrid size={13} />
          Categories
        </span>
        <span>
          <Search size={13} />
          Search
        </span>
        <span>
          <ShoppingBag size={13} />
          Cart{cart > 0 ? ` (${cart})` : ""}
        </span>
        <span>
          <ClipboardList size={13} />
          Orders
        </span>
      </div>
    </div>
  );
}

const navigationPages = Object.entries(pages).filter(([key]) => key !== "contact");


function navigateLink(event: React.MouseEvent<HTMLAnchorElement>, navigate?: (path: string) => void) {
  const href = event.currentTarget.getAttribute("href");
  if (!navigate || !href?.startsWith("/") ||
    event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  navigate(href);
}

function MobileNavigation({ page, onNavigate }: {
  page: string;
  onNavigate?: (path: string) => void;
}) {
  const openAssistant = useAssistant();
  const root = useRef<HTMLDivElement>(null);
  const toggleButton = useRef<HTMLButtonElement>(null);
  const expandedRef = useRef(false);
  const pending = useRef<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const reduced = useReducedMotion();

  function changeMenu(open: boolean, destination: string | null = null) {
    if (expandedRef.current === open) return;
    pending.current = destination;
    expandedRef.current = open;
    if (open) setMounted(true);
    setExpanded(open);
    if (!open) toggleButton.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!mounted || expanded) return;
    // An immediate close can precede the first painted transition, in which
    // case the browser does not dispatch transitionend.
    const timer = window.setTimeout(() => setMounted(false), reduced ? 0 : 360);
    return () => window.clearTimeout(timer);
  }, [mounted, expanded, reduced]);

  useLayoutEffect(() => {
    if (!mounted) return;
    const navigation = root.current;
    const scope = navigation?.closest(".saas-design-scope");
    const background = [...(scope?.querySelectorAll<HTMLElement>(":scope > main, :scope > footer") ?? [])]
      .filter(element => !element.inert);
    background.forEach(element => { element.inert = true; });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        changeMenu(false);
      }
      if (event.key !== "Tab") return;
      const controls = [...(navigation?.querySelectorAll<HTMLElement>("a[href], button") ?? [])]
        .filter(element => !element.closest("[inert]"));
      const first = controls.at(0);
      const last = controls.at(-1);
      const active = document.activeElement;
      if (!navigation?.contains(active) || (event.shiftKey ? active === first : active === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      background.forEach(element => { element.inert = false; });
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [mounted]);

  useEffect(() => {
    if (mounted || !pending.current) return;
    const destination = pending.current;
    pending.current = null;
    if (destination === "sales" || destination === "demo") {
      openAssistant(destination === "sales" ? "Contact sales" : "Book a demo");
    } else if (destination.startsWith("#") || !onNavigate) {
      window.location.assign(destination);
    } else {
      onNavigate(destination);
    }
  }, [mounted, onNavigate, openAssistant]);

  useEffect(() => {
    const desktop = window.matchMedia("(width > 990px)");
    const reset = () => {
      if (!desktop.matches) return;
      pending.current = null;
      expandedRef.current = false;
      setExpanded(false);
      setMounted(false);
    };
    desktop.addEventListener("change", reset);
    return () => desktop.removeEventListener("change", reset);
  }, []);

  return (
    <div className="mobile-navigation" ref={root} data-active={mounted || undefined}
      role={mounted ? "dialog" : undefined} aria-modal={mounted || undefined}
      aria-label={mounted ? "Main navigation" : undefined}>
      <a className="logo" href={isSubPageRoute(page) ? "/" : "#top"} onClick={event => {
        if (expandedRef.current && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) {
          event.preventDefault();
          changeMenu(false, event.currentTarget.getAttribute("href"));
        } else {
          navigateLink(event, onNavigate);
        }
      }}><img className="brand-wordmark" src="/images/buffetqr-logo.svg" width="160" height="34" alt="BuffetQR" /></a>
      <button
        ref={toggleButton}
        className="burger"
        aria-label={expanded ? "Close navigation" : "Open navigation"}
        aria-haspopup="dialog"
        aria-controls={mounted ? "mobile-navigation" : undefined}
        aria-expanded={expanded}
        onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          changeMenu(!expandedRef.current);
        }}
      >
        <span className="burger-icon" aria-hidden="true"><span /><span /></span>
      </button>
      {mounted && <div className="mobile-menu" id="mobile-navigation" inert={!expanded}>
        <div
          className="mobile-menu-panel"
          data-open={expanded}
          onTransitionEnd={event => {
            if (event.target === event.currentTarget && event.propertyName === 'opacity' && !expandedRef.current) setMounted(false);
          }}
          onClick={event => {
            const link = (event.target as Element).closest("a");
            if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            changeMenu(false, link.dataset.enquiry ?? link.getAttribute("href"));
          }}
        >
          <nav aria-label="Mobile">
            {navigationPages.map(([key, [label]], idx) => (
              <a
                key={key}
                href={landingDestination(key, page)}
                aria-current={(page === "/about" && key === "company") || (page === "/features" && key === "features") || (page === "/pricing" && key === "pricing") ? "page" : undefined}
                style={{ '--link-index': idx } as React.CSSProperties}
                onClick={event => {
                  const href = event.currentTarget.getAttribute("href");
                  if (href?.startsWith("/") && !href.includes("#")) {
                    event.preventDefault();
                    changeMenu(false, href);
                  }
                }}
              >
                {label}
              </a>
            ))}
            {!marketingOnly && <a
              className="mobile-login"
              href="/restaurant/login"
              style={{ '--link-index': navigationPages.length } as React.CSSProperties}
            >
              Login
            </a>}
          </nav>
          <div
            className="mobile-menu-actions"
          >
            <a href="#contact" data-enquiry="sales" className="btn outline">Contact Sales</a>
            <a href="#contact" data-enquiry="demo" className="btn">Book a Demo</a>
          </div>
        </div>
      </div>}
    </div>
  );
}

export function LandingShell({ page, onNavigate, children }: {
  page: string;
  onNavigate?: (path: string) => void;
  children: ReactNode;
}) {
  const nav = navigationPages
    .map(([k, v]) => (
      <a
        key={k}
        href={landingDestination(k, page)}
        onClick={event => navigateLink(event, onNavigate)}
        aria-current={(page === "/about" && k === "company") || (page === "/features" && k === "features") || (page === "/pricing" && k === "pricing") ? "page" : undefined}
      >
        {v[0]}
      </a>
    ));
  const openAssistant = useAssistant();
  const demoClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openAssistant("Book a demo");
  };
  const sales = <a href="/contact?type=sales" onClick={event => {
    event.preventDefault();
    openAssistant("Contact sales");
  }}>Contact Sales</a>;
  const book = (
    <a className="btn" href="/contact?type=demo" onClick={demoClick}>
      Book a Demo
    </a>
  );
  return (
    <div className="saas-design-scope">
    <MotionConfig reducedMotion="user">
      <header>
        <div className="wrap bar">
          {isSubPageRoute(page) ? <a className="logo" href="/" onClick={event => navigateLink(event, onNavigate)}><img className="brand-wordmark" src="/images/buffetqr-logo.svg" width="160" height="34" alt="BuffetQR" /></a> : logo}
          <nav>{nav}</nav>
          <div className="actions">
            {!marketingOnly && <a
              href="/restaurant/login"
              onClick={(e) => {
                if (onNavigate) {
                  e.preventDefault();
                  onNavigate("/restaurant/login");
                }
              }}
              className="btn ghost"
            >
              Login
            </a>}
            {sales}
            {book}
          </div>
          <MobileNavigation page={page} onNavigate={onNavigate} />
        </div>
      </header>
      {children}
      <footer className="site-footer">
        <div className="wrap footer-inner">
          <div className="footer-columns">
            <div>
              {isSubPageRoute(page) ? <a className="logo" href="/" onClick={event => navigateLink(event, onNavigate)}><img className="brand-wordmark" src="/images/buffetqr-logo.svg" width="160" height="34" alt="BuffetQR" /></a> : logo}
              <p>
                QR ordering, kitchen display
                <br />
                and restaurant billing.
              </p>
              <small>© {new Date().getFullYear()} BuffetQR</small>
            </div>
            <div>
              <b>Platform</b>
              <a href={landingDestination("product", page)} onClick={event => navigateLink(event, onNavigate)}>Product overview</a>
              <a href="/features" aria-current={page === "/features" ? "page" : undefined} onClick={event => navigateLink(event, onNavigate)}>Features</a>
              <a href="/qr-ordering-software-india" onClick={event => navigateLink(event, onNavigate)}>Restaurant ordering in India</a>
              <a href="/restaurant-software-tamil-nadu" onClick={event => navigateLink(event, onNavigate)}>Tamil Nadu</a>
              <a href="/restaurant-software-tirunelveli" onClick={event => navigateLink(event, onNavigate)}>Tirunelveli & nearby districts</a>
              <a href="/hotel-restaurant-qr-ordering" onClick={event => navigateLink(event, onNavigate)}>Hotel dining</a>
              <a href="/cinema-food-ordering" onClick={event => navigateLink(event, onNavigate)}>Cinema food counters</a>
              <a href={landingDestination("demo", page)}>Interactive demo</a>
              <a href="/how-it-works" onClick={event => navigateLink(event, onNavigate)}>How it works</a>
              <a href={landingDestination("pricing", page)} onClick={event => navigateLink(event, onNavigate)}>Plans & pricing</a>
            </div>
            <div>
              <b>Company</b>
              <a href="/about" aria-current={page === "/about" ? "page" : undefined} onClick={event => navigateLink(event, onNavigate)}>About Us</a>
              <a href={landingDestination("faqs", page)}>FAQs</a>
              {sales}
              <PrivacyFooterLinks />
            </div>
            <div>
              <b>Request a callback</b>
              <CallbackForm />
            </div>
          </div>
          <div className="footer-wordmark" aria-hidden="true"><img src="/images/buffetqr-logo.svg" width="2400" height="512" alt="" /></div>
        </div>
      </footer>
    </MotionConfig>
    </div>
  );
}

export function App({ page = "", onNavigate }: { page?: string; onNavigate?: (path: string) => void }) {
  // Cross-page navigation updates the URL before the landing sections mount.
  useLayoutEffect(() => {
    const id = window.location.hash.slice(1);
    if (id === "product" || id === "demo" || id === "faqs") {
      document.getElementById(id)?.scrollIntoView({ behavior: "instant" });
    }
  }, []);

  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const walkthrough = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = walkthrough.current;
    if (!element) return;
    if (!('IntersectionObserver' in window)) {
      element.poster = tourPoster;
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        element.poster = tourPoster;
        observer.disconnect();
      }
    }, { rootMargin: '500px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const openAssistant = useAssistant();
  const demoClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openAssistant("Book a demo");
  };
  const book = <a className="btn" href="#contact" onClick={demoClick}>Book a Demo</a>;
  return (
    <LandingShell page={page} onNavigate={onNavigate}>
      <main id="top">
        <div className="hero-scroll">
        <div className="wrap hero">
          <div className="hero-copy">
            <div className="hero-eyebrow">RESTAURANT ORDERING PLATFORM</div>
            <h1>
              Better ordering.<br />
              Smoother service.
            </h1>
            <p>
              Bring digital menus, table ordering, kitchen operations and billing
              together in one connected restaurant platform.
            </p>
            <div className="buttons">
              <a href="#contact" className="btn" onClick={demoClick}>
                Book a demo <ArrowRight size={16} aria-hidden="true" />
              </a>
              <a
                href="#demo"
                className="btn outline"
                onClick={(e) => {
                  e.preventDefault();
                  if (video.current) video.current.poster = tourPoster;
                  dialog.current?.showModal();
                  video.current?.play().catch(() => {});
                }}
              >
                <Play size={13} fill="currentColor" aria-hidden="true" />
                See how it works
              </a>
            </div>
            <p className="hero-note">
              Built for independent restaurants and multi-location businesses.
            </p>
          </div>
          <div className="phone-track">
            <div className="phone-scene">
              <motion.div
                className="photo"
                initial={{ opacity: 0.65, y: 24, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.55, ease: EASE }}
              >
                <PhoneMockup />
              </motion.div>
            </div>
          </div>
        </div>
        </div>
        <dialog
          ref={dialog}
          onClose={() => video.current?.pause()}
          aria-label="Product walkthrough"
        >
          <div className="flex justify-between items-center p-4">
            <b>BuffetQR · Product walkthrough</b>
            <button
              aria-label="Close video"
              onClick={() => dialog.current?.close()}
            >
              <X />
            </button>
          </div>
          <video
            controls
            playsInline
            ref={video}
            preload="none" width={1920} height={1080}
            src={PRODUCT_TOUR_URL}
          />
          <a
            className="more"
            href="#demo"
            onClick={() => dialog.current?.close()}
          >
            Try the interactive demo <ArrowRight />
          </a>
        </dialog>

        <OrderingSteps />

        <section
          id="demo"
          className="soft"
          
          
          
           data-marketing-reveal
        >
          <div className="wrap split">
            <video
              controls
              playsInline
              preload="none" width={1920} height={1080}
              ref={walkthrough}
              src={PRODUCT_TOUR_URL}
              aria-label="BuffetQR ordering and billing product walkthrough"
            />
            <div>
              <h2>From scan to settlement</h2>
              <p>
                Follow a guest order from the table menu through the kitchen
                display and into the cashier’s billing view.
              </p>
              <a className="btn" href="#contact" onClick={demoClick}>
                <ScanLine size={18} />
                Book a live walkthrough
              </a>
            </div>
          </div>
        </section>

        <UseCasesSection />

        <section className="wrap" id="pricing">
          <h2>Plans and pricing</h2>
          <PublicPlans onSelect={planCode => openAssistant("Book a demo", { planCode })} />
        </section>

        <div id="company">
          <Story onNavigate={onNavigate} />
          <section
            className="soft company-intro"
            
            
            
             data-marketing-reveal
          >
            <div className="wrap split">
              <h2>Built for busy restaurants</h2>
              <div>
                <p>
                  BuffetQR sends table orders directly to the kitchen, helping restaurant teams in Tirunelveli, Tamil Nadu and across India start preparing dishes sooner.
                </p>
                <p>
                  Whether you run a café or a multi-branch chain, each
                  restaurant’s orders, bills and reports stay separate. Get
                  started with the devices you already use.
                </p>
                <a href="#product" className="more">
                  Explore BuffetQR <ArrowRight />
                </a>
              </div>
            </div>
          </section>
        </div>

        <section
          id="faqs"
          className="wrap split"
          
          
          
           data-marketing-reveal
        >
          <h2>Service & setup</h2>
          <div>
            {LANDING_FAQ.map(([q, a], i) => {
              const isOpen = openFaq === i;
              return (
                <div
                  key={q}
                  className="faq-item"
                  data-open={isOpen || undefined}
                >
                  <button
                    type="button"
                    className="faq-trigger"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : i)}
                  >
                    <span>{q}</span>
                    <Plus />
                  </button>
                    {isOpen && (
                      <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.16 }}
                      >
                        <p>{a}</p>
                      </motion.div>
                    )}
                </div>
              );
            })}
          </div>
        </section>

        <section
          id="contact"
          className="soft"
          
          
          
        >
          <div className="wrap split">
            <div>
              <h2>Book a free demo</h2>
              <p>
                We’ll walk through your menu setup, kitchen tickets and billing
                needs. Send your request and we’ll contact you to arrange a time.
              </p>
              {Object.entries(import.meta.env)
                .filter(([k]) =>
                  ["VITE_PHONE", "VITE_EMAIL", "VITE_LOCATION"].includes(k),
                )
                .map(([k, v]) => (
                  <div key={k}>
                    <a
                      href={
                        k.endsWith("PHONE")
                          ? "tel:" + v
                          : k.endsWith("EMAIL")
                            ? "mailto:" + v
                            : undefined
                      }
                    >
                      {String(v)}
                    </a>
                  </div>
                ))}
            </div>
            <div className="buttons">
              <a className="btn" href="/contact?type=demo">Book a Demo <ArrowRight size={17} /></a>
              <a className="btn outline" href="/contact?type=sales">Contact Sales</a>
            </div>
          </div>
        </section>
      </main>
    </LandingShell>
  );
}
