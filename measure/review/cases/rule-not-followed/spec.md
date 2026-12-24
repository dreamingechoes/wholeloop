---
slug: collapse-repeated-spaces-in-titles
status: draft
---
# Say when a task is late

## Goal
The list can mark the tasks that should be finished already.

## Context
Tasks have a due day as text, such as 2026-12-31. Nothing compares it with today.

## Acceptance criteria
- [ ] A task due yesterday is late — checked by test "is late after its day"
- [ ] A task due today is not late — checked by test "is not late on its day"
- [ ] Existing behaviour is unchanged — checked by command "npm test"

## Out of scope
- Reminders, and time zones other than UTC.

## Checks
npm test, with the new tests added to dates.test.js

## Open questions
