# ServeQR — Multi-Tenant Isolation & Governance Test Report

**Seeded Tenants Tested:** `abc-restaurant` (`OWNER` Rahul, `KITCHEN` Staff) vs. `spice-courtyard` (`OWNER` Ananya), plus `SUPER_ADMIN` (`admin@serveqr.io`).

| ID | Scenario | Expected | Actual / Evidence | Status |
| :--- | :--- | :--- | :--- | :---: |
| MT-01 | Restaurant A Owner reading Restaurant B orders | `403 Forbidden` | `403` (`api_audit.mjs`) | **PASS** |
| MT-02 | Restaurant A Owner reading Restaurant B tables, menu, payments | `403 Forbidden` | `403 / 403 / 403` (`full_api_audit.mjs`, `TENANT-01`) | **PASS** |
| MT-03 | Kitchen staff reading Restaurant B KDS queue | `403 Forbidden` | `403` (`orderKds.test.ts`) | **PASS** |
| MT-04 | Kitchen staff calling `/super-admin/*` or owner-only `/menu/categories` & `/payments/summary` | `403 Forbidden` | `403 / 403 / 403` | **PASS** |
| MT-05 | Cross-tenant Socket.IO `subscribe:branch` & cross-table `subscribe:order` | `{ ok: false }` | `crossBranchRejected=true` (`realtime_audit.mjs`, `socketAuth.test.ts`) | **PASS** |
| MT-06 | Cross-table guest order read (`Table 5` reading `Table 4` order) | `404 Not Found` | `404` (`full_api_audit.mjs`, `failure_scenarios.mjs` #22) | **PASS** |
| MT-07 | Subscription expiration lockout (`BR-04`) | `402 SubscriptionInactiveError` | `402` (`guestOrdering.test.ts`) | **PASS** |
| MT-08 | Super Admin restaurant suspension & reactivation | `INACTIVE` → guest `402`; `ACTIVE` → guest `200` | `402 -> 200` (`TENANT-02`, `failure_scenarios.mjs` #20) | **PASS** |
| MT-09 | Staff role downgrade & deactivation mid-session | Immediate `403` on active JWT | `200 -> 403 -> 403` (`AUTH-01`) | **PASS** |
| MT-10 | Tenant creation & atomic onboarding | Tenant, Restaurant, Branch, Owner, Subscription, TaxRules, AuditLog | Verified (`superAdmin.test.ts` 3/3) | **PASS** |
| MT-11 | Tenant-scoped menu cache isolation | Keyed `${restaurantId}:${branchId}` | Implemented & verified (`guestSession.service.ts`) | **PASS** |
| MT-12 | Tenant self-service data export / deletion API | No endpoint implemented | Marked **NOT APPLICABLE** | **NOT APPLICABLE** |
