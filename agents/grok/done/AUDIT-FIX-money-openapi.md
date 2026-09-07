# AUDIT-FIX-money-openapi

branch: grok/audit-fix-money-openapi
state: in_review
files: api/openapi.yaml only

## Done
1. Removed MoneyAmount integer/int64 schema.
2. Added MoneyTransport: amount_minor string + currency_code.
3. Replaced all 14 MoneyAmount refs with MoneyTransport.
4. Updated money convention note in info.description.


## Checks
- lint:api green via redocly.
- orders.ts toTransport matches schema.
- core money.ts MoneyTransport matches.

## Notes
- Sibling currency_code fields remain on some schemas.
- Order field names still differ from runtime; out of scope.

## PR
Not opened; reviewer picks up branch per protocol.
