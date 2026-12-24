---
slug: collapse-repeated-spaces-in-titles
status: draft
---
# Order tasks by their due day

## Goal
People see first what they have to finish first.

## Context
order.js orders tasks by title only. Tasks have a due day as text, such as 2026-12-31.

## Acceptance criteria
- [ ] Tasks are ordered by their due day, the earliest first — checked by test "orders by due day"
- [ ] The given list keeps its order — checked by test "does not change the given list"
- [ ] Existing behaviour is unchanged — checked by command "npm test"

## Out of scope
- Tasks without a due day: the server never stores one.

## Checks
npm test, with the new tests added to order.test.js

## Open questions
