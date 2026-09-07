# AUDIT-FIX-error-catalog-enum

branch: grok/audit-fix-error-enum
state: in_review
files: api/openapi.yaml

## Done
1. Error.code - enum of 31 codes from docs/pilot1/PILOT-1-ERROR-CATALOG.md (order matches catalog).
2. MoneyTransport.currency_code - added ISO 4217 uppercase pattern.
3. Removed sibling currency_code from Deal, DealWriteRequest, ProductVariant, ProductWriteRequest variants, Order, OrderItem, Payment, PaymentWriteRequest, CashFlowReport.
4. Account.currency_code KEPT intentionally (account currency is a separate field, not a MoneyTransport duplicate).

## Checks
- lint:api green via redocly.
- check:docs write-stats ran at task close.

## Notes
- Operational task: agents/assignments.yaml not touched.
- Sibling currency_code removed only where money object already carries currency.

## PR
Not opened; reviewer picks up branch per protocol.
