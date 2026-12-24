---
slug: clean-empty-export
type: fix
status: draft
difficulty: normal
---
# Name an export that has no orders

## Goal
The name of the file says when an export has no orders.

## Context
exportRoute in src/route.js always names the file orders.csv in the content-disposition header, and it already has the list of orders before it writes that header. Without orders, exportOrders returns only the header line.

## Acceptance criteria
- [ ] With no orders between the two dates, the content-disposition header is `attachment; filename="orders-empty.csv"` — checked by test "names an empty export"
- [ ] With one order, it is still `attachment; filename="orders.csv"` — checked by test "keeps the name of an export with orders"
- [ ] The text of an export without orders is still `id,date,total` and the end of its line — checked by test "keeps the header of an empty export"

## Out of scope
- A message in the page before the download.

## Checks
npm test

## Open questions
