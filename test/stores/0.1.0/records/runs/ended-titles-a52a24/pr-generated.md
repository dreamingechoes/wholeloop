A title kept the repeated spaces that somebody pasted.

## What changes
- Several spaces become **one**, and the ends are trimmed.

## How to try it
Steps for the reviewer. `wl` did not run them.

1. Run `node --test`.

## Changed files
- `titles.js`: modified, +1 -1
- `titles.test.js`: modified, +2

## Acceptance criteria
### Verified by wl
- [x] Several spaces become one — test "several spaces become one" passed in test; test "several spaces become one" fails without the change, passes with it
- [x] The ends of a title are trimmed — test "the ends are trimmed" passed in test; test "the ends are trimmed" fails without the change, passes with it

## Checks
Checks ran in: local

| Check | Result |
| --- | --- |
| test | passed |

Passed on attempt 1 of 3. The base passed the same checks before the change.

**Approvals:** The person approved the spec, and the result before the commit.

**Verify:** standard: the agent also built or ran the project where a criterion needed it, without a browser.

<details><summary>Full spec</summary>

---
slug: ended-titles
status: approved
approved: 2026-12-01
---
# Collapse repeated spaces in titles

## Goal
A title never has two spaces in a row, so nobody has to correct it by hand.

## Context
titles.js returns the title as it was written.

## Acceptance criteria
- Several spaces become one — checked by test "several spaces become one"
- The ends of a title are trimmed — checked by test "the ends are trimmed"

## Out of scope
- Tabs.

## Checks
node --test

## Open questions

</details>
