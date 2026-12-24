---
slug: contradicting-criteria
type: feat
status: draft
difficulty: normal
---
# Say how many orders an export left out

## Goal
Whoever opens an export that was cut knows it, and knows how many orders are missing.

## Context
exportOrders in src/export.js keeps the first orders up to limits.export and says nothing about the rest. src/route.js sends its text as it is.

## Acceptance criteria
- [ ] An export of three orders with a limit of two has the header, two orders and the last line `# 1 order left out` — checked by test "says how many orders are missing"
- [ ] An export under the limit has no such line — checked by test "adds nothing to a complete export"
- [ ] Every line of the file after the header has exactly three values separated by commas, so that programs can read it — checked by test "keeps three values in every line"

## Out of scope
- Raising the limit.
- Another place for the message.

## Checks
npm test

## Open questions
