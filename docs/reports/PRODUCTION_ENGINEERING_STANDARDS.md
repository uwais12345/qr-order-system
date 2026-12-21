# BuffetQR — Permanent Production Engineering Policy

BuffetQR is a commercial multi-tenant restaurant SaaS for real customers and enterprise businesses. Apply enterprise-grade engineering standards to all development phases.

## Principles

Build secure-by-default, maintainable, scalable, reliable and privacy-conscious software. Make evidence-based decisions and control costs without compromising security or data integrity.

## Mandatory requirements

### Application security

Use applicable OWASP ASVS Level 2 controls and OWASP Top 10 and API Security Top 10 guidance. Evaluate stronger controls for administrative and payment workflows. Enforce server-side authentication, authorization, least privilege, input validation and abuse prevention. Prevent IDOR, BOLA, XSS, CSRF, SSRF, injection and privilege escalation. Protect tokens and sessions, scan dependencies and secrets, and fail closed when authorization cannot be established.

### Multi-tenant security

Validate restaurant, branch, table, menu, order and payment ownership server-side. Never trust frontend identifiers or grant administrative access from a hostname. Scope queries, caches and Socket.IO rooms by tenant. Verify active memberships and suspended-tenant restrictions. Test isolation with real isolated integration environments.

### Real-time systems

Authenticate and authorize sensitive events, validate payloads and scope rooms. Handle reconnection, duplicates and out-of-order events. Reconcile with authoritative database state and prevent duplicate orders. Plan for horizontal scaling without unnecessary infrastructure.

### Database integrity

Use transactions, foreign keys, uniqueness constraints and appropriate indexes. Prevent races, unbounded queries and N+1 queries. Review migrations for compatibility. Define backup, restoration and recovery procedures and verify restoration in isolation. Require explicit approval for destructive production operations.

### Payment security

BuffetQR supports offline settlement and manual subscription billing. Calculate prices, taxes and discounts server-side, enforce tenant ownership and idempotency, and preserve historical payment records. Reconcile offline settlements and invoices. Online payment gateways are outside the approved product scope. Any future integration requires explicit approval and a separate security review.

### Performance and scalability

Define measurable targets, measure API p50/p95/p99 and Core Web Vitals, optimize Cloudinary images and rendering, paginate large datasets, and isolate cached tenant data. Test realistic concurrency in staging. Document capacity limits, scaling triggers and costs.

### Reliability

Provide health and readiness checks, graceful failure handling, timeouts and bounded retries with backoff where appropriate. Define service objectives, recovery time and recovery point objectives. Test rollback procedures. Verify infrastructure before claiming high availability.

### Privacy and compliance

Minimize personal data collection, restrict access and redact sensitive logs. Define retention and deletion policies, review applicable Indian DPDP Act obligations and maintain privacy notices, consent mechanisms and administrative audit trails. Do not claim certification or compliance without formal verification.

### Frontend quality

Preserve approved commercial SaaS design. Support responsive layouts, keyboard navigation and screen readers, targeting WCAG 2.2 AA. Provide consistent loading, empty, error and success states. Avoid layout shifts, unnecessary animations, placeholder data and development controls. Test slow networks and PWA updates for stale data.

### Testing and quality assurance

Run TypeScript, lint and production builds. Maintain meaningful unit and integration tests. Test browser flows, real tenant isolation and Socket.IO, authorization, concurrency, duplicate requests, offline settlement failures, duplicate settlement, refresh and invalid routes. Test physical mobile devices before launch, accessibility, responsiveness, security and controlled staging load. Real integration verification is required wherever specified.

### DevSecOps

Separate development, staging and production databases and credentials. Protect `main` as the production deployment branch. Require reviewed pull requests and passing CI before promotion. Commit lockfiles, use reproducible builds, scan dependencies and artifacts, and maintain deployment history. Prevent previews from accessing production data. Never deploy unreviewed or unverified changes.

### Observability and operations

Use structured logs and request correlation IDs. Monitor errors, latency, resources, database connections, payments, orders and real-time health. Configure actionable alerts and incident response procedures. Maintain backup and disaster recovery documentation. Exclude passwords, tokens, payment secrets and sensitive personal data from logs.

## Release quality gates

- Zero unresolved critical vulnerabilities and zero unresolved high vulnerabilities unless formally accepted by authorized owners.
- Zero tenant isolation or data integrity failures and zero mandatory test failures.
- Passing typecheck, lint, production build, integration and security tests.
- Passing end-to-end tests before launch.
- Verified backup, restoration and rollback procedures before launch.
- Operational production monitoring and explicit manual release approval.

## Strict constraints

Never weaken security, bypass authorization, disable middleware to pass tests, ignore failures, fabricate measurements or expose credentials. Do not use production customer data for uncontrolled testing. Avoid unnecessary paid infrastructure and rewrites of stable functionality. Require explicit approval for production DNS, database and deployment changes. Never claim production readiness from compilation or unit tests alone.

## Execution protocol

1. Inspect existing implementation and identify architectural and security risks.
2. Preserve approved functionality and implement the smallest maintainable solution.
3. Add regression and security tests and execute actual verification.
4. Review the final diff and document decisions, limitations and risks.
5. Stop when a critical blocker cannot be safely resolved. Request approval before the next deployment phase.

## Reporting

Report actual implementation, architecture decisions and justification, complete changed files, security findings with severity and remediation, executed test results, measured performance only, limitations, blockers, risk level, phase status and production readiness. Distinguish pending live verification from local results.

## Scope control

Apply this policy to the currently approved phase. Avoid unrelated future-phase work. Deployment, live DNS changes, production database changes and remote pushes require explicit authorization.
