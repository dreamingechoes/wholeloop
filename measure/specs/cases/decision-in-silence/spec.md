---
slug: decision-in-silence
type: fix
status: draft
difficulty: normal
---
# Make the export open in columns everywhere

## Goal
An export opens in columns in the spreadsheets that use a comma for decimals.

## Context
src/export.js joins the values of each order, and the header, with a comma. The test in src/export.test.js compares the whole text.

## Acceptance criteria
- [ ] The header of an export is `id;date;total` — checked by test "separates the header with semicolons"
- [ ] Each order is a line with its three values separated by semicolons — checked by test "writes a line for each order"

## Out of scope
- Other formats of file.

## Checks
npm test

## Open questions
