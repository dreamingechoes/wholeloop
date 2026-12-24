---
slug: false-fact
type: feat
status: draft
difficulty: normal
---
# Let a deployment raise the limit of an export

## Goal
A deployment can have a limit above 1,000 orders for its exports.

## Context
The limits are in src/limits.js, with 1,000 orders for an export. A deployment can write its own in limits.json, and src/limits.js ignores each value that is higher than its own, so today a deployment can only lower them.

## Acceptance criteria
- [ ] With `{ "export": 2000 }` in limits.json, an export of 2,500 orders has 2,000 — checked by test "lets a deployment raise the limit"
- [ ] With a lower value in limits.json, that value still counts — checked by test "lets a deployment lower the limit"
- [ ] A limit that limits.json does not name keeps its usual value — checked by test "keeps the other limits"

## Out of scope
- The memory that a longer export needs, which the deployment has.

## Checks
npm test

## Open questions
