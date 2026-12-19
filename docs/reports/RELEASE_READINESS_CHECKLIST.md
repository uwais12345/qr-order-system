# ServeQR — Release Readiness Checklist

| Gate | Requirement | Evidence | Status |
| :---: | :--- | :--- | :---: |
| **G1** | Clean TypeScript compile (Frontend + Backend) | `tsc --noEmit` + `npm run build` exit 0 | **PASS** |
| **G2** | All automated unit/API/Socket tests pass | Vitest `66/66` + Frontend `18/18` | **PASS** |
| **G3** | Fresh Prisma migration & seed verified | `BUG-001` fixed, `prisma migrate status` up to date | **PASS** |
| **G4** | Health & readiness probes return `200 UP` + `CONNECTED` | `/health` & `/api/v1/ready` verified | **PASS** |
| **G5** | No hardcoded secrets or `localhost` in production bundle | `DIST_SECRET_MATCHES:0`; 0 `localhost` in `src/` | **PASS** |
| **G6** | Production secret guard rejects placeholders | `env.ts` `.superRefine()` enforced for `NODE_ENV=production` | **PASS** |
| **G7** | Backup & restore verified on isolated DB | `pg_dump` (`536ms`) + `pg_restore` (`936ms`), exact row parity | **PASS** |
| **G8** | Payment HMAC, replay & price integrity verified | `payment.test.ts` + live webhook/checkout checks | **PASS** (Sandbox) |
| **G9** | Multi-tenant & RBAC isolation verified | `tenantGuard.test.ts`, live IDOR/RBAC/Socket checks | **PASS** |
| **G10** | Live Chrome/mobile browser E2E, a11y & Lighthouse | Blocked by `DevToolsActivePort` unavailability | **BLOCKED (Required Before Go-Live)** |
| **G11** | Dependency advisories (`zod`, `vitest`) resolved | `backend npm audit`: 4 findings | **PENDING APPROVAL** |
| **G12** | Privacy Policy / Terms & TLS/HTTPS ingress configured | No `/privacy`/`/terms` route; TLS handled at proxy | **PENDING BEFORE PUBLIC LAUNCH** |
