# Cloudflare marketing-only deployment

## Scope

This release serves public marketing pages only. Account access, restaurant
ordering, online enquiries and live pricing are unavailable until a separately
approved backend-compatible release. The normal Vercel and local Vite builds
retain their existing behaviour. Tenant routing remains deferred.

The complete earlier frontend work is preserved locally on
`codex/phase4e-preserved-frontend` at `8320660`. Backend and CI/CD files are
outside this PR's scope.

## Build settings

- Worker name: `buffetqr`
- Production branch: `main`
- Root: repository root
- Node: 22
- Build: `npm ci && npm run build:cloudflare`
- Deploy after separate approval: `npx wrangler deploy`
- Output: `dist`
- Worker entry: `cloudflare/worker.mjs`

The dedicated Vite mode enforces marketing-only behaviour even if
`VITE_MARKETING_ONLY=false`. Ordinary `npm run build` is unchanged.
No backend credentials or API variables are required for this build.

## Exact preflight hostname

`PREFLIGHT_HOST` in `wrangler.jsonc` is empty by default. Empty or malformed
values deny workers.dev requests. Obtain the actual account subdomain from
Cloudflare Workers & Pages and confirm the Worker URL in its Domains & Routes
settings. Set the exact hostname to `buffetqr.<account-subdomain>.workers.dev`
without a scheme, path or wildcard. Never guess the account subdomain.

If the Worker does not yet exist, confirm the account subdomain in the dashboard
before the approved first deployment. If it cannot be confirmed, the initial
approved deployment will deny preflight access until the exact value is set
and a follow-up deployment is approved. Apex and www are the only approved
custom marketing hosts. Do not configure custom domains or DNS until separately
approved. App, API and restaurant hosts are denied.

## Release gates and rollback

Run frontend tests, Worker tests, lint and the Cloudflare production build.
After deployment approval, verify the exact preflight URL, public page refresh,
restricted routes, and unavailable enquiry/pricing states. Confirm no backend
requests occur. Keep the existing Vercel deployment and DNS intact. Roll back
to a known-good Worker version with approval if necessary. Live routing and
backend integration remain unverified.
