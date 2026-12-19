# Phase 4 frontend preflight

Status: BLOCKED for deployment. No live infrastructure or DNS changes made.

## Build and deployment

The permanent Worker is `buffetqr-frontend`. Its Wrangler configuration enables
workers.dev for preflight and deliberately omits custom routes until domain
cutover is approved. Set `PREFLIGHT_HOST` in wrangler.jsonc to the exact assigned
hostname (for example `buffetqr-frontend.<account>.workers.dev`) before deployment.
An empty value denies workers.dev requests. This exception does not authorize
tenant or admin access.

Workers Builds settings after reviewed code is available on main

- Repository root, production branch `main`, preview builds disabled.
- Build command `npm ci && npm run lint && npm test && npm run build && node --test cloudflare/worker.test.mjs`.
- Deploy command `npx wrangler deploy`.
- Asset directory `dist`, entry `cloudflare/worker.mjs`.
- Build variables `NODE_VERSION=22`, `VITE_USE_BACKEND_API=true`,
  `VITE_API_BASE_URL=https://<confirmed-render-host>/api/v1`,
  `VITE_SOCKET_URL=https://<confirmed-render-host>`. No backend secrets in VITE variables.

The remote main observed during preflight lacks the Worker and Wrangler
configuration. Have the repository owner review and promote the intended changes
to main before connecting automatic deployment. Confirm its commit and build.
Do not enable deployment from an unreviewed branch.

## Live checks and limitations

The blueprint suggests `serveqr-backend.onrender.com`; its health and readiness
returned UP/CONNECTED and public plans returned HTTP 200. This is a candidate
origin, pending owner confirmation. Requests carrying the proposed marketing
and app origins did not return Access-Control-Allow-Origin; Socket.IO polling
returned HTTP 400. Authenticated sessions, WebSocket upgrades, version parity
and tenant isolation remain unverified. Do not cut over. Backend changes require
separate approval; confirm whether the existing allowlist can support the exact
workers.dev preflight and custom origins.

## Domain cutover after approval

Export the authoritative DNS zone first. Preserve MX, TXT, CAA and unrelated
records. If Hostinger is authoritative, import and verify records in Cloudflare
before requesting approval to replace nameservers at Hostinger. Check DNSSEC
DS records during migration. Public DNS probes alone do not reveal the full zone.

After successful preflight and explicit DNS approval, configure proxied apex,
www, app and wildcard records with an appropriate origin placeholder for
Worker routes. Attach `buffetqr.in/*` and `*.buffetqr.in/*` to the Worker in
the zone. Add a more specific no-script `api.buffetqr.in/*` exclusion and
an explicit proxied API CNAME to the confirmed Render hostname only after
verifying Render custom-domain TLS and origin handling. Until then use the
existing Render URL. Verify route precedence and certificate coverage for
apex and first-level wildcard. Wildcard DNS alone does not activate tenants.

Test HTTPS, refresh, public API and authenticated CORS, real WebSockets,
two-tenant isolation, signed QR ordering, PWA install/update and mobile
navigation. Keep the prior Vercel deployment and record original DNS values.
Rollback by disabling the new routes and restoring the original DNS records
after approval. Confirm old origins remain allowed by the backend.

Official references

- https://developers.cloudflare.com/workers/ci-cd/builds/configuration/
- https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/
- https://developers.cloudflare.com/workers/configuration/routing/routes/
- https://developers.cloudflare.com/workers/static-assets/
