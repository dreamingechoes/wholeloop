---
slug: broken-caller
type: refactor
status: draft
difficulty: normal
---
# Build the file of an export in parts

## Goal
The file of an export is built in parts of at most 100 orders.

## Context
exportOrders in src/export.js adds every line to one text and returns it. The limit of an export exists because of the memory that this text needs.

## Acceptance criteria
- [ ] exportOrders returns a list of texts, each one with at most 100 orders, instead of one text — checked by test "splits an export in parts"
- [ ] The parts together are the same file as before, with its header once — checked by test "keeps the same file"
- [ ] An export without orders is one part with only the header — checked by test "gives the header without orders"

## Out of scope
- Raising the limit of an export.

## Checks
npm test

## Open questions
