# ServeQR — Order Consistency & Concurrency Report

| ID | Consistency Invariant | Mechanism Verified | Test Evidence & Outcome | Status |
| :--- | :--- | :--- | :--- | :---: |
| OC-01 | Duplicate checkout with same `idempotencyKey` creates at most 1 order | `Payment.idempotencyKey` `@unique` + `withCheckoutRetry` + `catch` replay lookup (`BUG-008`) | Live concurrent `Promise.all` returned `s1=200, s2=201` with identical `orderId` | **PASS** |
| OC-02 | Concurrent conflicting KDS transitions cannot overwrite each other or duplicate history | Atomic conditional `tx.customerOrder.updateMany({ where: { id, restaurantId, status: existing.status } })` (`BUG-009`) | Live `ACCEPTED` vs `CANCELLED` returned `[200, 409]` with 1 history row; `orderKds.test.ts` passed | **PASS** |
| OC-03 | Invalid state machine transitions & unauthorized `CANCELLED` blocked | `validateOrderTransition` (`orderStateMachine.ts`) | `PENDING→SERVED` (`400`), `KITCHEN` `CANCELLED` (`403`), `PREPARING→CANCELLED` (`400`), `REJECTED` reason <3 chars (`400`) | **PASS** |
| OC-04 | Unavailable (`SOLD_OUT`) or price-changed items caught inside `Serializable` checkout tx | `CheckoutService.placeOrder` re-verifies availability & DB prices atomically | `409 ITEMS_UNAVAILABLE`, `409 PRICE_CHANGED` (`failure_scenarios.mjs` #5, #6) | **PASS** |
| OC-05 | Decimal currency & tax rounding (`ROUND_HALF_UP`) without floating-point drift | `decimal.js` (`pricing.ts`) + PostgreSQL `Decimal(10,2)` | `33.33 + 2.5% CGST (0.83) + 2.5% SGST (0.83) = 34.99` (`I18N-01`) | **PASS** |
| OC-06 | Order + Items + Modifiers + TaxLines + Payment + Cart reset commit atomically | Single `prisma.$transaction` (`Serializable`) | Verified in `checkout.service.ts` + `guestOrdering.test.ts` | **PASS** |
| OC-07 | Kitchen HTTP resync recovers orders placed while Socket.IO was disconnected | `GET /orders?activeOnly=true` + `ServeQRStore.tsx` `onReconnect` | `foundAfterReconnect=true` (`failure_scenarios.mjs` #17) | **PASS** |
