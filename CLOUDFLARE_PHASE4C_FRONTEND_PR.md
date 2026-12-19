# Phase 4C — frontend-only preparation

Status: local preparation only. Production release is NOT READY.

## Branch strategy

The original `codex/phase4c-frontend-preparation` retains the Phase 3 history
and all uncommitted Phase 4B work. The separate
`codex/phase4c-frontend-pr` worktree starts from current remote main and
contains a frontend snapshot for review. It preserves main's history and
leaves backend files unchanged. The original branch retains the unique local
commits. No merge or push has been performed.

At review time main was 8116fcf and the original local HEAD was 6e5e06e.
The committed trees had seven unique commits each. A Git merge-tree simulation
reported no conflicts for those committed trees. It does not cover uncommitted
changes or guarantee a future merge remains conflict-free.

The frontend PR contains the reviewed frontend file changes, including prior
marketing refinements and Worker configuration. Review its full diff before
approval. The Phase 4B backend origin guard remains in the original worktree
and is intentionally excluded from this frontend-only PR.

## Marketing-only release mode

Set `VITE_MARKETING_ONLY=true` at build time. Public marketing pages remain
available. Account, ordering and subscription routes show an unavailable
message. Enquiries do not collect or submit data. Pricing shows an unavailable
state without contacting the backend. The assistant launcher and login links
are hidden. The regular mode remains available when the flag is false.

This is a build-time flag, not an authorization boundary. Backend security
remains independently required. Do not activate tenant routes in this phase.

## Cloudflare Workers Builds — after approval

1. Confirm Render's linked branch and auto-deploy setting, Vercel's production
   branch and deployment checks, and GitHub branch protection. Obtain approval
   for any action that can trigger a deployment. The Render blueprint includes
   a migration pre-deploy command. Do not trigger it in this phase.
2. Review the frontend-only diff and run CI. Open a PR to main only after
   owner approval. Preserve the original branch and Vercel deployment.
3. In Cloudflare Workers & Pages, connect a Worker named `buffetqr`
   to the repository. Select production branch `main`, repository root,
   Node 22, build `npm ci && npm run build`, deploy `npx wrangler deploy`.
   Disable preview builds. The Wrangler entry is `cloudflare/worker.mjs` and
   static assets are `dist`. Connecting Builds can immediately deploy, so
   perform this step only after explicit deployment approval.
4. Set build variables `VITE_MARKETING_ONLY=true`,
   `VITE_USE_BACKEND_API=true`,
   `VITE_API_BASE_URL=https://serveqr-backend.onrender.com/api/v1`,
   `VITE_SOCKET_URL=https://serveqr-backend.onrender.com` and `NODE_VERSION=22`.
   Marketing-only mode does not use the backend URLs. Do not add secrets.
5. Set `PREFLIGHT_HOST` in wrangler.jsonc to `buffetqr.<ACCOUNT_SUBDOMAIN>.workers.dev` (replace the placeholder with the account subdomain shown in Workers & Pages). Use only the hostname, without scheme or path. Confirm the account subdomain before deployment. An empty value denies access to the workers.dev hostname. Keep custom routes
   absent until separate DNS approval. Check the workers.dev site at desktop
   and mobile widths, refresh public pages, and confirm restricted routes and
   unavailable enquiry states. Verify response headers and PWA behavior.
6. Leave DNS and nameservers unchanged. Obtain separate approval for custom
   domain routing after the preflight passes. Do not activate app or wildcard
   tenant routes until backend compatibility and live security checks pass.

## Rollback

Keep the last known-good Vercel deployment and record existing DNS before any
future cutover. With approval, roll back the Worker version or disable its
routes and restore the previous DNS. No backend or database rollback is
required for this marketing-only preparation.

## Frontend PR draft

Base: main. Head: codex/phase4c-frontend-pr. Title: Prepare BuffetQR marketing-only Cloudflare Worker.

Scope: Worker static assets, restricted hostname handling, and marketing-only availability states. No backend changes. Verification: frontend tests, Worker tests, lint and production build. Deployment and DNS remain separately approved.
