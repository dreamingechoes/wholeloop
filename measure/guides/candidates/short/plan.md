---
about: What changes a decision while planning, for a model with little context
---

# Writing a spec, in short

1. **The repository goes first.** Read its guidance file and the code that the change touches. Where they
   disagree with this guide, follow them.
2. **Follow each value** from where it is read to where it is shown. Mark in Context what you did not follow.
3. **Name what to reuse.** Look for the rule, format or helper that already exists, and put its file in Context.

## Sections

- **Goal**: one or two sentences on what changes for somebody, not how.
- **Context**: why it is needed, and the files and functions involved.
- **Acceptance criteria**: three to seven. More than seven are two changes.
- **Out of scope**: what the change leaves out, with a reason.
- **Checks**: those that `wl plan start` printed, and each new test.
- **Success**, only when a user will notice: how to tell after the release.

`difficulty:` is `easy` for one known place with an existing pattern, `hard` when several parts must agree, data
changes shape, or there is concurrency, security or money, and `normal` otherwise. For easy and hard, add
`Why easy:` or `Why hard:` to Context.

## Each criterion

One line, one behaviour that anybody can pass or fail: `'a  b'` becomes `'a b'`, not "titles are handled".
Write one for each error case. End it with exactly one of these, and nothing after it:

- `— checked by test "<test name>"`. At least one test has to fail without the change.
- `— checked by command "<command>"`, which exits with 0 when the criterion holds.
- `— checked by the person`, only for what needs eyes or judgement, and never for every criterion.

A test or command proves everything on its line. Split the line when it proves only a part.

## When the work has an issue

Keep its criteria and its words. Add only what makes them possible to check. Put everything you change,
add or drop under `## Differences from the issue`, before Out of scope, with the reason.

## Before you finish

- Is there a number for each size, time or limit that matters?
- Does something break for existing data or users?
- Could somebody build it without this conversation?
