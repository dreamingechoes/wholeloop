---
slug: criterion-that-cannot-fail
type: fix
status: draft
difficulty: normal
---
# Refuse an export whose dates are the wrong way round

## Goal
A range that ends before it starts is refused with a message instead of giving an empty file.

## Context
exportRoute in src/route.js passes both dates to store.ordersBetween without comparing them. Dates have the form 2027-01-31, so comparing them as text keeps their order.

## Acceptance criteria
- [ ] A range that ends before it starts is answered with 400 and a message that names both dates — checked by command "node src/route.js"
- [ ] A range of one day still gives its orders — checked by test "accepts a range of one day"

## Out of scope
- Checking that each date exists.

## Checks
npm test

## Open questions
