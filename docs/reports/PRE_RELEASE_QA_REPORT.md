# BuffetQR pre-release QA report

## Executive decision

**NO-GO for production release.** The automated suites and isolated PostgreSQL
checks passed, and Chrome rendered the public site and authenticated workspaces.
Production configuration, live provider integration, physical-device behavior and
full manual accessibility acceptance remain unverified. These are release gates,
not confirmed production incidents.

No production database was accessed. No real payment or customer email was sent.
No commit, push or deployment was performed. Existing working-tree changes were
preserved.

## Scope and inventory

| Surface | Routes | Features and coverage |
| --- | --- | --- |
| Marketing | `/`, `/about`, `/features`, `/how-it-works`, `/pricing`, `/contact`, `/privacy` | Navigation, ordering previews, pricing, FAQs, assistant, consent, privacy |
| Demo | `/book-demo`, `/book-demo/success` | Enquiry, validation, confirmation and activation guidance |
| Guest | `/menu/:slug?table=:table&branch=:branch&token=:token` | Signed QR, table entry, menu, modifiers, cart, checkout, status, billing and recovery |
| Restaurant | `/restaurant`, `/restaurant/login`, `/restaurant/dashboard`, `/restaurant/orders`, `/restaurant/menu`, `/restaurant/kitchen`, `/restaurant/tables`, `/restaurant/qr`, `/restaurant/billing`, `/restaurant/reports`, `/restaurant/subscription`, `/restaurant/settings` | Owner and kitchen access, orders, catalog, QR, branches, staff, billing, reports, subscription |
| Super Admin | `/super-admin`, `/super-admin/dashboard`, `/super-admin/restaurants`, `/super-admin/restaurants/:id`, `/super-admin/demo-requests`, `/super-admin/subscriptions`, `/super-admin/payments`, `/super-admin/reports`, `/super-admin/settings` | Provisioning, activation, suspension, plan management, payments, reporting, tenant permissions |
| Account | `/login`, `/activate-account`, `/subscription`, `/subscription-expired`, `/payment-success`, `/payment-failed` | Login, logout, invite, subscription access and payment return |
| Shared | Applicable routes | PWA, offline recovery, notifications, motion, dialogs, keyboard and responsive navigation |

Inventory derived from `src/domain/portalRoutes.ts`, `src/App.tsx` and portal
modules. A listed feature is not automatically a passed test. Coverage below
distinguishes rendering, automated tests and unverified journeys.

## Execution and safety

- Real Chrome 158.0.8127.108 via Playwright. Browser viewports and touch are
  emulated. Firefox and WebKit executables were unavailable. No physical iOS or
  Android device was tested.
- Public sweep used Vite development rendering with isolated API failures.
  Production-build preview was tested separately. External browser requests were
  blocked or intercepted. Pricing and consent checks used synthetic fixtures.
- PostgreSQL 16 ran in a new loopback-only Docker container. Applied all 16
  migrations to the empty database, ran integration tests, then removed the
  container and its anonymous volume. A separate fresh container with the
  repository's synthetic seed supported browser login and QR checks. Temporary
  backend and container were stopped afterward.
- Payment gateways were test adapters or synthetic credentials. No live payment,
  SMS or email delivery was attempted.

## Results by perspective

| Perspective | Verified | Remaining |
| --- | --- | --- |
| Visitor | Public route rendering, pricing success/empty/error and focus refetch, assistant questions and confidential fallback, consent accept/decline/withdrawal, mobile menu and keyboard dismissal | Complete manual form and assistive-technology review, live email delivery |
| Guest | Valid signed QR, menu, item customization and cart rendered in Chrome against the isolated API. Invalid QR showed a recovery message. PostgreSQL tests cover ordering, split payments, duplicate/concurrent settlement and status restrictions | Full browser checkout and tracking, real payment provider and physical QR camera |
| Owner | Authenticated dashboard, orders, menu, kitchen, tables, QR, billing, reports, subscription and settings rendered against seeded DB | Full manual edit/delete workflows and external payment checkout |
| Kitchen | Authenticated kitchen route rendered. Automated tests cover status transitions, voice parsing and socket authorization | Physical microphone and end-to-end voice recognition |
| Super Admin | Authenticated dashboard, restaurants, demo requests, subscriptions, payments, reports and settings rendered | Full manual lifecycle and plan publication through UI |
| Security | PostgreSQL tests cover session revocation, role changes, suspension, tenant isolation, payment invariants and real Socket.IO behavior | Independent penetration test, production infrastructure and credentials |

Authenticated browser coverage confirms route rendering after login, not every
button or full workflow. Browser failure notices in the isolated preview are
expected because service workers were deliberately blocked in those checks.

## Responsive matrix

The public sweep recorded 145 route/viewport observations in
[the matrix](docs/qa-evidence/matrix.json). Widths were 320, 360, 375, 390, 393,
430, 768, 820, 1024, 1280, 1366, 1440 and 1920 px, plus landscape home checks
at 844 × 390 and 1024 × 768. No document-width overflow or page exceptions
were recorded. The first sweep sampled lazy portal routes before hydration;
protected pages were retested in the production preview. This is a layout
measurement and visual spot check, not proof that every element is unclipped.

[Production preview results](docs/qa-evidence/production-browser.json) cover
protected and invalid-route screens at 320, 390, 768 and 1280 px.
[Authenticated browser results](docs/qa-evidence/isolated-live-browser.json)
record desktop checks against the isolated database, including a guest cart
with one item. Owner, kitchen and Super Admin sign-in used synthetic seed users.

## Motion and interaction

Normal and reduced motion were tested separately in Chrome. Repeated menu
open/close, Escape and Company navigation passed. Normal motion samples changed
from opacity 0.57 and a vertical transform to opacity 1 and identity transform.
Reduced motion reported no transform. The mobile menu initially failed to
unmount on an immediate close when no transition event fired. A cancellable
fallback timer now completes that lifecycle.

[Frame samples](docs/qa-evidence/mobile-motion-samples.json) and
[Chrome timeline trace](docs/qa-evidence/mobile-motion-trace.json) are available
for inspection. [Early frame](docs/qa-evidence/nav-frame-0.png),
[middle frame](docs/qa-evidence/nav-frame-3.png) and
[settled frame](docs/qa-evidence/nav-frame-9.png) show the rendered menu.
The trace is a short interaction recording, not a device-wide frame-rate audit.

## Performance

Local development measurements are diagnostic only. Four sampled home loads
reported LCP 788–928 ms and CLS 0–0.014. A production-preview Fast 4G emulation
used 150 ms latency, 1.6 Mbps download and 750 Kbps upload. The final sample
reported LCP 2372 ms, CLS 0 and DOMContentLoaded 1735 ms. Earlier samples
reported LCP 2860 ms and 2320 ms, demonstrating variability around the 2.5 s
target. [Fast 4G and PWA evidence](docs/qa-evidence/pwa-fast4g.json).
No field INP measurement or Lighthouse score was obtained. Validate all three
Core Web Vitals on deployed infrastructure with real-user data.

The production build emitted an approximately 192 kB main JS chunk, 219 kB
React vendor chunk, 125 kB motion chunk and 173 kB CSS before compression.
Portal chunks are lazy loaded. These are build sizes, not total page transfer.

## Accessibility and UI

A Chrome sample checked visible controls and heading counts on Home, Features,
Pricing, About and Book Demo. No unnamed controls were detected by the basic
DOM heuristic. Tab moved focus to a button on each page. See
[accessibility sample](docs/qa-evidence/accessibility-sample.json).
This does not establish WCAG 2.2 AA conformance. Manual screen-reader,
contrast over imagery, zoom, keyboard focus visibility and physical touch
reviews remain necessary.

Visual spot checks covered desktop and mobile pricing, home, About and the
mobile menu. The design and responsive ordering layouts were retained.
A service-worker failure notice could cover the mobile menu toggle. It now
appears below the mobile header.

## Content and data integrity

- Removed unsupported 20+ client claims and a 15-minute onboarding promise
  from public home content.
- Replaced unconditional zero-commission and full-access pricing headings.
  Actual fees and features can vary by configuration.
- Removed fixed trial-duration and review-time promises from demo and FAQ copy.
  Trial duration is configurable on the backend.
- Identified the hero menu as a sample. Clearly labelled interactive preview
  prices remain illustrative.
- Production builds now always use the backend rather than allowing the local
  demonstration store when the environment flag is absent. Public plans
  continue to come from the public API.
- Other legacy marketing modules contain static trial copy. Confirm they remain
  unreachable before release and review them before reusing them.

## Defects and resolution

| Severity | Route / reproduction | Expected and observed | Status |
| --- | --- | --- | --- |
| P1 | Production build without backend flag | Real backend data required; local demo store could be selected | Fixed in API mode selection |
| P1 | First visit, register worker, go offline and reload | Recovery UI expected; cached shell could reference missing assets and render blank | Fixed with asset-aware shell fallback and offline recovery page; tested |
| P2 | Mobile menu, immediately open and close | Panel should unmount; missing transitionend could leave it mounted | Fixed with cancellable fallback timer; repeated tests passed |
| P2 | Mobile, service-worker registration failure | Header controls should remain usable; notice intercepted toggle | Fixed notice placement |
| P2 | Malformed encoded QR slug | Invalid link should recover; decoding could throw | Fixed and regression tested |
| P2 | Home, pricing and demo copy | Claims should reflect verified data; unsupported counts, guarantees and fixed trial duration appeared | Corrected targeted public copy |

No P0 was confirmed by these tests. Unknown production configuration and
incomplete manual acceptance remain release blockers until verified.

## Security and privacy

Backend tests exercised role and tenant guards, signed QR validation, rate
limiting, session revocation and payment invariants. The service worker bypasses
API, socket, authorization and tokenized requests. Consent tests confirmed
no analytics tag before consent, persistence of decline, and withdrawal after
acceptance. Analytics network requests were intercepted during testing.

These checks do not certify security or legal compliance. Verify production
HTTPS, CORS, trusted proxy handling, secrets, provider callbacks, rate limits,
privacy disclosures and log redaction in the actual deployment environment.
No environment secrets are included in this report.

## Modified files

- `src/services/apiClient.ts`
- `src/domain/serveqrLogic.ts`, `src/domain/serveqrLogic.test.ts`
- `src/views/marketing/SaasDesignLanding.tsx`, `PricingPage.tsx`,
  `MarketingSite.tsx`, `BookDemoPage.tsx`, `marketingContent.ts`
- `src/components/pwa/PwaRuntime.tsx`
- `public/sw.js`, `public/offline.html`, `src/hooks/usePwaInstall.test.ts`
- This report, `docs/qa-evidence/` and local QA scripts under `.assistant-check/`

Some marketing files were already untracked at the start. This list describes
files touched for this audit, not all existing working-tree changes.

## Verification commands

| Check | Result |
| --- | --- |
| Frontend `npm run lint` | Passed |
| Frontend `npm test` | 126 passed |
| Frontend `npm run build` | Passed |
| Backend `npm test` | 228 passed across 31 files |
| Backend `npm run build` | Passed |
| Backend `npm run test:pg` | 36 passed across 2 files on isolated PostgreSQL |
| `git diff --check` | Passed |
| Chrome production preview | Navigation, pricing states, consent and assistant checks passed |

Scripts are in `.assistant-check/qa-*.mjs` and `qa-server.ts`. They use the
locally installed Playwright Core and Chrome executable. The live script requires
an explicitly isolated loopback backend and synthetic seeded database.

## Before and after

| View | Before | After |
| --- | --- | --- |
| Home desktop | [Before](docs/qa-evidence/home-1280-before.png) | [After](docs/qa-evidence/home-1280-after.png) |
| Home mobile | [Before](docs/qa-evidence/home-390-before.png) | [After](docs/qa-evidence/home-390-after.png) |
| Pricing desktop | [Before](docs/qa-evidence/pricing-1280-before.png) | [After](docs/qa-evidence/pricing-1280-after.png) |
| About mobile | [Before](docs/qa-evidence/about-390-before.png) | [After](docs/qa-evidence/about-390-after.png) |

Screenshots use reduced motion and an unavailable isolated pricing API.
About is unchanged. They capture the first targeted content corrections;
subsequent fixes concern navigation, recovery and sample labels.

## Release checklist

- [ ] Confirm production API URL, socket origin, CORS, HTTPS and SPA rewrites.
- [ ] Verify approved public plans and current commercial terms in the actual
  Super Admin environment.
- [ ] Verify email, payment sandbox, webhook signatures and operational alerts
  using authorized staging integrations.
- [ ] Complete browser-based order placement, status tracking, cancellation,
  billing, staff permissions and admin edits on staging.
- [ ] Complete physical iOS/Android, Safari/Firefox, screen-reader, zoom and
  contrast checks.
- [ ] Validate field performance, service-worker updates and rollback.
- [ ] Obtain release approval after all critical journeys pass.

No deployment is authorized by this report.
