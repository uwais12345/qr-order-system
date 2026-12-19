# Phase 4B — deployment blocker resolution

Status: BLOCKED pending owner-approved live configuration and deployment.
Production readiness remains NOT READY. No live settings were changed.

## Evidence

The confirmed backend is https://serveqr-backend.onrender.com.
Public health and readiness returned UP / CONNECTED. Public plans returned 200.
Requests with Origin https://buffetqr.in, https://www.buffetqr.in and
https://app.buffetqr.in returned no Access-Control-Allow-Origin header.
Engine.IO polling returned 400, code 3, Bad request for these origins and
a sample workers.dev origin. Without Origin it returned a valid Engine.IO
open packet. This isolates origin rejection as the observed handshake issue;
server logs and deployed commit are still needed to confirm the exact live
implementation and configuration. No authenticated production accounts were used.

## Local implementation

HTTP and Socket.IO already share `isAllowedTenantOrigin`. Explicit origins
come from CLIENT_ORIGIN; canonical restaurant origins require an active
restaurant and active account. Reserved names, nested hosts, non-HTTPS and
unrecognized hosts are rejected unless explicitly configured. The live
deployment's commit and environment cannot be inferred from public responses.

The local Socket.IO server now also checks the shared origin policy in
Engine.IO `allowRequest` for WebSocket-only handshakes. Polling CORS headers
alone do not enforce WebSocket origin policy. Authentication and room checks
remain in place. Requests without Origin still require socket authentication.
No database changes or migrations are required for this fix.

## Proposed Render configuration — approval required

Preserve every currently approved Vercel origin in CLIENT_ORIGIN, then append
`https://buffetqr.in,https://www.buffetqr.in,https://app.buffetqr.in` and the
exact assigned `https://buffetqr-frontend.<account>.workers.dev` origin.
Replace the account placeholder with the real hostname. Use comma-separated
origins without trailing slashes, paths or wildcards. Do not add a wildcard
tenant origin. Confirm the workers.dev hostname is controlled by this project.
Keep ENABLE_CUSTOMER_ONLINE_PAYMENTS=false. Preserve all other settings.
No database changes, credentials or new services are needed.

## Git and deployment safety

Remote main was 8116fcf (PR #26); local HEAD 6e5e06e. Each has seven
commits absent from the other. Main includes the earlier Pages compatibility
work but lacks the local Workers entry/config, tenant routing, Phase 3 offline
hardening and policy files. The diff also includes lockfile and backend changes.
The current Phase 4/4B changes are uncommitted and must be reviewed separately.

1. Record current live deploy SHAs, Render linked branch, auto-deploy setting,
   pre-deploy command, Vercel production branch and rollback deployment.
2. Obtain explicit approval before disabling auto-deploy or changing env.
   Protect against automatic deployments on both platforms before any push.
3. Preserve the worktree and create a reviewed integration branch from
   current origin/main. Integrate the local commits and reviewed uncommitted
   changes, resolving conflicts and reviewing the complete diff. Do not
   force-push or replace main. Run CI and isolated security tests.
4. Obtain approval for a PR and promotion. Render can auto-deploy its linked
   branch on merge; Vercel can automatically promote its production branch.
   Render's repository blueprint contains `npx prisma migrate deploy` as
   pre-deploy. Verify the actual service setting and arrange a reviewed
   migration-free deployment path before approving any backend deployment.
5. After separate approval, apply the origin configuration and deploy the
   reviewed backend. Verify the deployed SHA, public CORS, real WebSocket
   upgrades and authorized tenant isolation before frontend deployment.
6. Configure Workers Builds for main, repository root, Node 22,
   `npm ci && npm run lint && npm test && npm run build && node --test cloudflare/worker.test.mjs`,
   deploy `npx wrangler deploy`, assets `dist`. Disable preview builds.
   Set VITE_USE_BACKEND_API=true, VITE_API_BASE_URL to the confirmed backend
   plus /api/v1, and VITE_SOCKET_URL to the backend origin. Set the exact
   PREFLIGHT_HOST in wrangler.jsonc. Verify workers.dev first.
7. Request separate DNS/route approval after successful preflight. Preserve
   Vercel and the existing DNS records for rollback.

## Rollback

With approval, restore the recorded CLIENT_ORIGIN and previous known-good
Render deployment, checking that no pre-deploy migration will run. Keep old
Vercel origins in the allowlist. Revert the Worker to its previous version or
disable its routes and restore the recorded DNS records after approval.
Verify the old frontend, health, authentication and sockets. No database
rollback is part of this plan.

References

- https://render.com/docs/deploys
- https://render.com/docs/blueprint-spec
- https://vercel.com/docs/git
