# Frontend release review

## Changes awaiting release

The release combines the application and UI work merged in PR #33 with the SEO guides and subsequent branding and public-page updates in PR #34. PR #34 now targets main. Its review and deployment remain pending.

- Apply the owner's uploaded SVG logo and icon to the marketing header, footer, assistant icon, favicon, Apple icon and installable-app icons. Derived PNG and ICO files use the uploaded icon with a white background. Maskable icons use additional padding.
- Redesign the privacy page with section navigation and readable mobile layout. Preserve its existing description of data handling and rewrite the copy in plain English. Enable the existing consent component in marketing mode so the preferences button works there.
- Replace the old `/how-it-works` layout with the current site header, footer and ordering-step presentation. Preserve the indexed URL.
- Use the current navigation on demo request, confirmation and application error pages. Preserve existing form handling.
- Correct cross-page section links for all public subpages, including the five SEO guides. Remove FAQ structured data from pages where that FAQ content is no longer rendered.
- Allow the exact `/tour.mp4` asset through the Worker so the product video can load. Preserve byte-range and HEAD requests for video playback and seeking.

## Verification

- TypeScript, frontend tests, Worker tests, production builds and rendered SEO validation are checked locally.
- Twelve public URLs were checked at desktop width 1280 and mobile width 390 in marketing and full application builds. Checks covered the shared header and footer, uploaded logo, page heading, canonical URL, mobile menu and navigation targets.
- Demo request, confirmation and application error layouts were checked locally in full mode at both widths. The confirmation check used synthetic browser-session data. No real enquiry was submitted.
- Five cross-page navigation anchors were checked against their target pages.
- Privacy section links and cookie preference controls were checked in a browser.
- All eight Worker tests passed, including video range forwarding, media response headers and HEAD handling. The actual 40-second tour played through the Worker in a local browser at desktop and mobile widths. Modal playback, seeking, close-to-pause and inline playback passed. Build validation checks that the MP4 asset is present.
- The Render backend returned healthy status with a connected production database. Public pricing was accessible from the actual `https://buffetqr.in` browser origin. Login and enquiry preflight requests returned 204 with the correct allowed origin. The Engine.IO polling handshake returned 200 with the correct CORS headers.

Live permission and handshake checks do not establish successful staff authentication, enquiry persistence, email delivery, authenticated Socket.IO events or tenant isolation in production. Those workflows have not been exercised against production customer data. Physical-device verification remains separate from browser emulation.

## Release configuration

Cloudflare production build settings supplied by the owner use `npm ci && npm run build:cloudflare:full`, deploy command `npx wrangler deploy`, branch `main`, `NODE_VERSION=22`, `VITE_MARKETING_ONLY=false`, `VITE_API_BASE_URL=https://serveqr-backend.onrender.com/api/v1` and `VITE_SOCKET_URL=https://serveqr-backend.onrender.com`. The dashboard settings have not been independently reread during this review.

The deployed Render origin configuration was corrected to omit the trailing slash from `https://buffetqr.in`. Its effective browser permissions were verified. Existing Vercel origins were preserved in the value supplied by the owner.

## Owner release steps

1. PR #33 has merged. Verify its production build and deployment status.
2. PR #34 now targets main. Inspect the resulting diff, resolve any conflicts and allow the main-targeted checks to complete before approving it.
3. After an approved release, verify the active Cloudflare version, public pages and logo assets. Use an authorized test account and enquiry process for any live write tests.
4. Confirm the sitemap now contains all twelve public URLs and inspect the new pages in Search Console. Search Console ownership and the original seven-page sitemap submission were completed by the owner. New-page indexing and favicon appearance remain Google's processing decisions.
5. Retain the previous Cloudflare Worker version for rollback if verification reveals a regression.

No backend code, production database or DNS change is included in these pending frontend updates. Offline settlement and manual subscription billing remain the approved product scope.
