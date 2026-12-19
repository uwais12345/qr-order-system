# BuffetQR tenant routing

## Request flow

`buffetqr.in` / `app.buffetqr.in` / `*.buffetqr.in` → Cloudflare Worker → static React assets → `api.buffetqr.in/api/v1` → Express → PostgreSQL. Socket.IO connects directly to the API. The API hostname must have a more specific DNS record and bypass the frontend Worker route.

Workers Static Assets supports SPA fallback and a single deployment. Pages cannot attach wildcard custom domains. The Worker runs first for host validation. This consumes Worker requests even for assets. Cloudflare recommends Workers Static Assets for new projects. See [routing](https://developers.cloudflare.com/workers/configuration/routing/routes/), [assets](https://developers.cloudflare.com/workers/static-assets/), [Pages limitations](https://developers.cloudflare.com/pages/platform/known-issues/) and [pricing](https://developers.cloudflare.com/workers/platform/pricing/).

## Proposed configuration

Build with `npm ci` then `npm run build`. Use `wrangler.jsonc` with `dist` assets. Set `VITE_USE_BACKEND_API=true`, `VITE_API_BASE_URL=https://api.buffetqr.in/api/v1` and `VITE_SOCKET_URL=https://api.buffetqr.in` at build time. Configure the backend `CLIENT_ORIGIN` with explicit trusted marketing and app origins. Active restaurant origins are checked against the database for HTTP and Socket.IO CORS. Configure HTTPS and the existing backend secrets in the backend host only.

In Cloudflare DNS, plan proxied wildcard `*` pointing to a proxied origin placeholder as described in the [Workers routes documentation](https://developers.cloudflare.com/workers/configuration/routing/routes/). Attach the apex and app host to the frontend route, using proxied DNS records. Configure `api` separately to the backend provider using that provider's supported TLS and proxy setup. Specific records take precedence over wildcard DNS. Add explicit exceptions for any other infrastructure hosts. Confirm Universal SSL covers the apex and first-level wildcard, and verify issuance before cutover. No live records have been changed.

Cloudflare permissions needed for eventual deployment are Workers Scripts edit and zone Workers Routes edit, plus DNS edit for DNS changes. Scope permissions to the account and zone. Keep preview builds pointed at staging APIs and databases.

## Tenant and QR behavior

Restaurant creation validates DNS labels and reserved names and retains the database uniqueness constraint. Existing slugs must be audited before rollout. QR URLs generated for production hosts use the restaurant subdomain and `/table/{code}`. Existing signed QR parameters are preserved, and legacy `/menu/{slug}?table=...` remains supported. Guest sessions validate the QR token against the restaurant and table. Administrative authorization continues to use authenticated membership.

## Costs and rollout

The public menu is read-only and requires the matching canonical tenant Origin. Ordering still requires the existing signed table QR and guest session. The public preview selects the first active branch by ID. Review this default for multi-branch restaurants before launch. The menu endpoint returns no-store responses.

Local verification covers TypeScript, builds, existing regression suites, hostname unit tests and direct Worker handler checks. Wrangler is not installed in this workspace, so the actual local Workers runtime, asset headers, service worker behavior and full two-tenant database integration remain unverified. The local database slug audit could not connect. Do not promote until these checks pass. The wildcard Worker route needs an explicit more-specific API route exclusion or equivalent routing configuration before deployment.

Workers Free has daily request and CPU limits. Paid Workers starts at USD 5/month before overages. Review current Cloudflare limits and traffic before enabling production. The existing backend and database costs remain separate. No paid subscription is configured here.

Before cutover, audit existing slugs, verify actual wildcard TLS, DNS precedence, API CORS, WebSocket upgrades, PWA scopes, old printed QR domains and payment callbacks in staging. Keep the old Vercel domain available for printed QR codes and rollback. Test browser refresh and two real restaurants with identical table codes. Rollback by restoring the prior frontend DNS and keeping the previous deployment available. No database migration is required.
