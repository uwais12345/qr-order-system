# Restaurant portal verification

## Scope

Kitchen display, order actions, billing, and offline settlement were checked using synthetic data in a disposable local PostgreSQL database.

## Changes

- Disable repeated order actions until the server responds and keep cancellation dialogs open on failure.
- Add a kitchen sound toggle with browser audio permission and event deduplication.
- Include older active tickets and load additional order history on demand.
- Read unpaid orders from the payment ledger, including partial payments, and restrict combined settlements to one branch.
- Retry an unconfirmed settlement using the same idempotency key and payload. Session storage preserves the attempt across refresh when available.

## Local verification

- Frontend type check and 154 tests passed.
- Backend type check and 237 tests passed, with 16 tests skipped.
- PostgreSQL integration suite passed 42 tests, including unpaid pagination and branch isolation.
- Cloudflare Worker tests and the production build passed.
- Chromium verified delayed actions, kitchen sound and mute, reconnects, rejection, serving, cash settlement, and retry after a lost partial-payment response.
- The built public pages passed the SEO checks.

Physical device audio and production deployment remain unverified. If session storage is unavailable, a browser refresh can lose the pending settlement attempt.
