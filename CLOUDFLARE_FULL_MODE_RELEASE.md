# Cloudflare full-mode release

This PR changes the UI and prepares application routes. Merging to main may trigger a production deployment. Review the following with the deployment owner before merging.

1. Confirm the deployed Render backend version and that CLIENT_ORIGIN preserves existing origins and includes https://buffetqr.in. Verify HTTP CORS and Socket.IO using the approved origin. Keep online payments disabled.
2. Confirm the Cloudflare production build command uses the normal full build (`npm run build:cloudflare:full` after `npm ci`). The existing `build:cloudflare` command selects marketing-only mode.
3. Set the production build variables `VITE_MARKETING_ONLY=false`, `VITE_API_BASE_URL` to the verified backend URL ending in `/api/v1`, and `VITE_SOCKET_URL` to the same backend origin. Keep credentials out of build variables.
4. Review the Worker runtime opt-in in wrangler.jsonc and the existing deployment settings. Changes to production configuration and deployment require owner approval.
5. Verify the UI, assistant, pricing, enquiries and login in an isolated environment. Avoid submitting real enquiries or changing production accounts during testing.
6. After an approved release, verify the active Worker version and public pages. Retain the previous Worker version for rollback.

Tenant subdomain routing and DNS changes are outside this release.
