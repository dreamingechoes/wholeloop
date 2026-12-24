---
slug: missing-request
type: feat
status: draft
difficulty: normal
---
# Refuse an export of more than 366 days

## Goal
An export of more than 366 days is refused.

## Context
exportRoute in src/route.js reads both dates from the query and does not look at how far apart they are. Dates have the form 2027-01-31.

## Acceptance criteria
- [ ] An export of 367 days, counting both ends, is answered with 400 and never asks the store — checked by test "refuses more than 366 days"
- [ ] An export of 366 days, counting both ends, still gives its orders — checked by test "accepts 366 days"

## Out of scope
- The limit of orders of an export.

## Checks
npm test

## Open questions
