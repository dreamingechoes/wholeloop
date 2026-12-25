---
about: What changes a decision while building, for a model with little context
---

# Building a change, in short

1. **The repository goes first.** Read its guidance file and the code next to the change. Copy its names,
   structure, errors and style of test.
2. **Reuse before you write.** Search for the rule, format or helper. If two places need it, both use one.
   Add no dependency for what the project already does.
3. **Change only what the spec asks for.** No other refactoring, renames or formatting. If the spec cannot be
   met that way, stop and tell the person.

## Tests

- One for each behaviour and one for each error case, with the exact names in the spec.
- Each new test has to fail without the change.
- Never weaken, skip or delete a test to make a check pass. If a test is wrong, stop and say so.

## Code

- Do once what does not depend on the item. No query, process, request or file read for each item.
- An error says what went wrong and what to do. Do not hide one, and keep secrets out of messages.
- A comment says why, never what the code already says.

## Checks

- `wl` runs the tests, the commands and the app of the criteria. Run one plain command at a time.
- `Verify: criteria` leaves the checks by the person to them. `standard` also builds or runs the project when
  a criterion shows only there. `thorough` also looks at a visual change in a browser.
- Put temporary files and the scripts that the spec names in the folder of the `Spec:` path, nowhere else.
- When a check fails, correct its cause. Read its message before you change anything.

## When a review holds the commit

Run `wl review run <slug>` with your longest time limit. For each open finding, correct the code, or run
`wl build answer <slug> <number> "<the place that proves it is right>"`. Then `wl check --for <slug>` and the
review again. When it says that the person decides, show the findings and wait. A turn that `wl` started
ends after the checks.

## What you leave

- Tell the person what changed, how each criterion was checked and what is left to them.
- `--why` has the reason and what you rejected, in plain paragraphs without line breaks.
- `summary.md`, next to the spec, keeps its headings: what was wrong and for whom, **What changes**,
  **How to try it** with commands that exist, and **Alternatives rejected**. Do not repeat what `wl` adds.
