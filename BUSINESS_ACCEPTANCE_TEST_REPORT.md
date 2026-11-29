# ServeQR — Business Acceptance Test Report

**Executed Live Against:** `http://127.0.0.1:5000/api/v1` + Socket.IO + PostgreSQL 16 (`scratch/business_acceptance.mjs`, `scratch/failure_scenarios.mjs`, `payment.test.ts`).

| Scenario | Description | Expected | Actual Result | Status |
| :---: | :--- | :--- | :--- | :---: |
| **A** | Super Admin onboards new restaurant → Owner adds 2nd branch → table/QR → menu item (₹150) → customer orders 2× → KDS `ACCEPTED→SERVED` → offline settle → `payments/summary` | `total=315.00` (5% GST), `verifiedRevenue=315.00` | Initially failed (`300.00` due to `BUG-010` branch-scoped tax rule); **Fixed** (`branchId: null`) & re-verified: `onboard=201, total=315.00, verifiedRev=315.00` | **PASS** |
| **B** | Customer scans QR → adds modifiers → updates qty → places `ONLINE` order → Kitchen receives `order:created` → Kitchen `ACCEPTED` → customer receives `order:status_updated` | Live Kitchen & Customer Socket.IO events | `kitchenSaw=true, guestGotAccepted=true` (plus `payment.captured` webhook & `verify` covered in `payment.test.ts`) | **PASS** |
| **C** | Two customers order simultaneously from Table `T01` | Distinct guest sessions & independent orders | `ordC=201` & independent T01 orders (`failure_scenarios.mjs` #2) | **PASS** |
| **D** | Two restaurants (`abc-restaurant` & onboarded bistro) process orders concurrently | Both succeed (`201`); cross-tenant read blocked (`404`/`403`) | `ordC=201, ordD=201, crossTenantOrderRead=404` | **PASS** |
| **E** | Kitchen disconnects Socket.IO → order placed → Kitchen reconnects & HTTP resyncs | Order recovered with zero duplicates | `recovered=true` | **PASS** |
| **F** | Payment webhook confirms `SUCCEEDED` & reconciles when client verification fails/drops | Webhook reconciles payment `SUCCEEDED` & revenue summary matches | Covered in `payment.test.ts` (webhook `payment.captured` + amount check); live DB-crash-mid-verify not injected | **PASS** (Mocked/Unit) |
| **G** | Restaurant suspended (`INACTIVE`) → guest blocked (`402`) → reactivated (`ACTIVE`) → restored (`200`) | `402 -> 200` | `suspended=402, reactivated=200` | **PASS** |
| **H** | Super Admin manages multiple restaurants & views audit logs without leakage | `200`, audit entries present | `dash=200, logs=10` | **PASS** |
