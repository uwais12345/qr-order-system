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

The public menu is read-only and requires the matching canonical tenant Origin. Ordering still requires the existing signed table QR and guest session. A single active branch opens automatically. Multiple branches require explicit selection, validated against the restaurant. The menu endpoint returns no-store responses.

Local verification includes Wrangler runtime hostname and SPA checks, security headers, real PostgreSQL HTTP tenant checks, authenticated staff and guest room isolation, order-event routing, revoked-session rejection, suspension eviction and branch pricing selection. The isolated database initially contained zero restaurants. The integration test creates and cleans up its fixtures. Guest socket handshakes reject suspended or unsubscribed restaurants. The frontend Worker rejects the API hostname locally. Configure a more-specific `api.buffetqr.in/*` route with no Worker script and a proxied backend DNS record before deployment. Live route precedence, PWA and TLS still require Phase 5 verification.

Workers Free has daily request and CPU limits. Paid Workers starts at USD 5/month before overages. Review current Cloudflare limits and traffic before enabling production. The existing backend and database costs remain separate. No paid subscription is configured here.

## API route exclusion and acceptance

Cloudflare documents that the most specific matching route wins and a route without a Worker script negates a less specific route. Configure `buffetqr.in/*` and `*.buffetqr.in/*` with the frontend Worker, and `api.buffetqr.in/*` with no script. Configure the `api` DNS record to the backend provider's supported origin with Cloudflare proxy enabled and valid origin TLS. Keep `*` proxied for tenant hosts. The explicit API record takes precedence over wildcard DNS. The no-script route must be managed in the zone and preserved when deploying Wrangler configuration.

The local Worker rejects the API hostname if it reaches the frontend. Wrangler local development exercises the Worker and assets, but does not reproduce zone DNS, route precedence or the backend origin. Verify API responses, WebSocket upgrades, TLS and route precedence in Phase 5. Production release remains blocked until live checks pass. Official reference [Cloudflare Workers routes](https://developers.cloudflare.com/workers/configuration/routing/routes/).

Before cutover, audit existing slugs, verify actual wildcard TLS, DNS precedence, API CORS, WebSocket upgrades, PWA scopes, old printed QR domains and payment callbacks in staging. Keep the old Vercel domain available for printed QR codes and rollback. Test browser refresh and two real restaurants with identical table codes. Rollback by restoring the prior frontend DNS and keeping the previous deployment available. No database migration is required.
