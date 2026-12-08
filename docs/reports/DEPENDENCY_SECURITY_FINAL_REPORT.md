# ServeQR — Dependency Security Final Report

## 1. Lockfile & Tree Consistency
- `npm ls --depth=0` exited **`0`** in both repository root and `backend/`.
- Live `npm audit --json` executed against npm registry for both manifests (zero blind `npm audit fix --force` run).

---

## 2. Frontend Dependencies (`package.json`)
- **Total Audited:** `352` (`232` prod, `69` dev, `97` optional, `1` peer).
- **Vulnerabilities Found:** **`0`** (Info `0`, Low `0`, Moderate `0`, High `0`, Critical `0`).

---

## 3. Backend Dependencies (`backend/package.json`)
- **Total Audited:** `308` (`165` prod, `144` dev, `53` optional).
- **Vulnerabilities Found:** **`4`** (`1` High Production, `2` Critical + `1` Moderate Development-Only):

| Package | Scope | Installed | Severity & Advisory | Fixed Version (`npm audit`) | Compatibility & Risk Assessment | Action Taken |
| :--- | :---: | :---: | :--- | :---: | :--- | :--- |
| **`zod`** | **Production** | `3.25.76` | **High** (`GHSA-mrhx-c7xc-m3w5`, CVSS `7.5`, CWE-770 memory exhaustion on oversized constrained collections, `<4.6.6`) | `4.6.7` (`isSemVerMajor: true`) | Latest `3.x` is already installed (`3.25.76`); no `3.x` patch exists. Upgrading to `4.x` breaks current Zod v3 code (`ZodError.errors` in `errorHandler.ts:58`, single-arg `z.record(z.unknown())` in `superAdmin.schema.ts`). Runtime risk reduced by `express.json({ limit: '1mb' })` and schema bounds | Documented; deferred major `4.x` migration pending approval |
| **`tinypool`** | **Dev Only** (via `vitest`) | `1.1.1` | **Critical** (`GHSA-5gmw-xhrv-c9v3`, `GHSA-85c8-ppgw-ccpr`, Prototype Pollution -> RCE in worker options, `<=2.1.1`) | `vitest@5.1.2` (`isSemVerMajor: true`) | Transitive dev-only test runner dependency; excluded from production container via `npm ci --omit=dev` in `backend/Dockerfile` | Documented; deferred major `vitest@5` update pending approval |
| **`@vitest/mocker`** | **Dev Only** (via `vitest`) | Transitive (`<=4.1.11`) | **Moderate** (`GHSA-82fw-gwwq-j7x9` path traversal, `GHSA-qxg6-89mg-rqv8` code injection) | `vitest@4.1.12` / `5.1.2` (`isSemVerMajor: true`) | Dev-only mock helper; not bundled or shipped to production runtime | Documented; deferred pending approval |
| **`vitest`** | **Dev Only** | `3.2.7` | **Critical** (via `tinypool`, `@vitest/mocker`, `0.0.95–4.1.10`) | `5.1.2` (`isSemVerMajor: true`) | Direct dev dependency; no breaking upgrades forced without explicit approval | All `74/74` existing tests green |

---

## 4. Safe Update Conclusion
- Zero compatible non-breaking patches remain uninstalled (`zod` is already latest `3.25.76`; `vitest` is already latest V3 `3.2.7`).
- Production Docker runtime (`npm ci --omit=dev`) excludes `vitest`, `@vitest/mocker`, and `tinypool`, leaving `zod@3.25.76` as the sole production advisory awaiting an approved Zod v4 migration PR.
