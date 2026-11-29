---
slug: collapse-repeated-spaces-in-titles
status: draft
---
# Collapse repeated spaces in titles

## Goal
Task titles never contain repeated spaces.

## Context
title() trims the ends but keeps repeated inner spaces, so 'a  b' stays 'a  b'.

## Acceptance criteria
- [ ] 'a  b' becomes 'a b' — checked by test "collapses repeated spaces"
- [ ] Existing behaviour is unchanged — checked by command "npm test"
- [ ] A pasted title reads naturally: `title('  Buy   milk  ')` gives `Buy milk` — checked by the person

## Out of scope
- Tabs and other whitespace.

## Checks
npm test, with the new test added to titles.test.js

## Open questions
