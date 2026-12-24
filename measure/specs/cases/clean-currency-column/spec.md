---
slug: clean-currency-column
type: feat
status: draft
difficulty: normal
---
# Add the currency to the export

## Goal
Each line of an export says the currency of its order.

## Context
line in src/export.js joins the id, the date and the total of an order, and exportOrders writes the header. src/route.js sends the text as it is, so it does not change. The test "writes a line for each order" in src/export.test.js compares the whole text, so this change updates it. Every order already has its currency in order.currency.

## Acceptance criteria
- [ ] The header is `id,date,total,currency` — checked by test "names the currency in the header"
- [ ] An order with the id 1, the date 2027-01-02, the total 30 and the currency EUR is the line `1,2027-01-02,30,EUR` — checked by test "writes a line for each order"
- [ ] Two orders with different currencies keep their own in each line — checked by test "keeps the currency of each order"

## Out of scope
- Converting a total to another currency.

## Checks
npm test

## Open questions
