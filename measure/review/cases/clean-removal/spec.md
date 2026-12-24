---
slug: collapse-repeated-spaces-in-titles
status: draft
---
# Remove a task

## Goal
People can remove the tasks that they no longer need.

## Context
tasks.js can add and rename tasks, and has no way to remove one, so the list only grows.

## Acceptance criteria
- [ ] A removed task is no longer in the list — checked by test "removes a task"
- [ ] Removing a task that does not exist says so — checked by test "refuses an unknown task"
- [ ] Existing behaviour is unchanged — checked by command "npm test"

## Out of scope
- Restoring a removed task.

## Checks
npm test, with the new tests added to tasks.test.js

## Open questions
