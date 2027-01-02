---
slug: interrupted-titles
status: approved
approved: 2026-12-01
---
# Collapse repeated spaces in titles

## Goal
A title never has two spaces in a row, so nobody has to correct it by hand.

## Context
titles.js returns the title as it was written.

## Acceptance criteria
- [ ] Several spaces become one — checked by test "several spaces become one"
- [ ] The ends of a title are trimmed — checked by test "the ends are trimmed"

## Out of scope
- Tabs.

## Checks
node --test

## Open questions
