# Writing a spec that holds

A spec is the contract for the build, the checks and the review. A good one is short, says what
changes for the user or the code, and lets anyone tell pass from fail for each criterion.

## The repository comes first

First read the repository's own guidance, the file `wl plan start` listed, and the linter and
formatter settings if the change touches style. Where they disagree, the repository wins.

## Goal

One or two sentences on the outcome, not the implementation: "Readers see how long each post
takes", not "add readingTime to getAllFilesFrontMatter".

## Context

Name why the change is needed and the files and functions involved. If a criterion relies on a
value reaching the place it is shown, follow it from where it is read through every function in
between. Mark what you did not follow as an assumption for the build to check first.

### Difficulty

The person can choose a model for each level, so `difficulty:` in the front matter says who builds:

- `easy`: one known place to change, a pattern the repository already has, criteria a test proves.
- `hard`: several parts that must agree, data that changes shape, concurrency, security or money,
  or a design with more than one reasonable answer.
- `normal`: the rest, and any doubt.

For easy and hard, give the reason on a line of Context, as in `Why hard: two services must agree`.
Leave the level out of a slice whose initiative has it, unless the code showed you another.

### Visible changes

Read the receiving page first. In Context, name its alignment, content width, heading-to-text
spacing, typography, classes or styles to reuse, and link colours and states. Borrow another page's style
only when the person asks. Compare the change with the receiving page at its supported widths
and themes. If a script inspects the built page, have it assert reuse of the existing classes.
For example: "The new list matches the landing page's centred heading style, body width, text spacing,
and link colours and focus states — checked by the person at 375px and 1280px in light and dark mode."

## Acceptance criteria

Three to seven criteria. More than seven usually means two pieces of work: split them. A guidance
line adopted from a lesson needs only one per file it changes: a plain search for the line, and
the person reading it in place.

Each criterion is **one observable behaviour**, on one line, that a reader can pass or fail without asking you.

| Weak | Strong |
| --- | --- |
| Titles are handled correctly | `'a  b'` becomes `'a b'` |
| Errors are handled | An unreadable data file prints its path and exits with 1 |
| The UI looks good | The reading time sits on the date's line below 1280px wide |

## When the work has an issue

`wl plan start` saves the issue next to the spec as `issue.md`. The issue is the starting point:

- Keep its criteria, its out-of-scope items and its wording, such as "1 minute" or "N minutes".
- Add only what makes them verifiable: a `checked by` form, a concrete example, a number.
- Anything you change, add beyond it or drop goes under a `## Differences from the issue`
  section, one line each with the reason, placed before Out of scope. The person approves those
  differences with the spec, and the pull request repeats them.

## How each criterion is checked

Every criterion ends with one of these forms, joined by "and" when it needs more than one, as in
`— checked by command "a" and command "b"`; repeating "checked by" after "and" reads the same:

- `— checked by test "<test name>"`: a test that proves the change, or an existing test that guards behaviour to keep. A test-backed fix or feature needs at least one test that fails without the change.
- `— checked by command "<command>"`: exits with 0 when the criterion holds; backticks for quotes. When `wl plan start` prints `App:`, `— checked by app command "<command>"` runs it against the running change, as `app-criteria.md` explains.
- `— checked by the person`, optionally followed by what to look at: "at 375px", "in dark mode".

Nothing may follow a test or command form on the line, or `wl plan approve` refuses it, as in
`— checked by command "npm test" (slow)`: put notes in Checks or Context.
A test or command proves everything its line states, in criteria and in Success alike. "Both
links show — checked by command `grep -q Previous page.html`" proves half. "The previous link
shows — checked by command `grep -q Previous page.html`", with a second line for the next link,
proves each claim: split a line until one check covers it.
Prefer them in that order. Anything a program can compute is checked by a test or a command, not
by the person. A short script next to the spec, named `.wholeloop/work/<slug>/<file>`
wherever `wl` keeps that folder, is a good command: it is never committed. When `wl plan start` lists checks kept by earlier work and this
change touches files one of them changed, use that script as a regression criterion checked by
command. If you replace a kept check on purpose, name it in a sentence in Context and say why.

Keep `the person` for what needs eyes or judgement, such as layout or wording: a spec where the
person checks every criterion is refused. Include one criterion for the project's own checks when
they matter, as the example below does.

## Non-functional requirements, when they matter

Add a criterion only when the change touches the area, with a number when there is one:

- **Performance:** data size, time or memory limits, no work repeated per item.
- **Errors:** what the user sees when input is missing, invalid or too large.
- **Security and privacy:** secrets never logged or committed, input validated at the boundary.
- **Compatibility:** supported platforms, browsers or versions.
- **Migration:** what happens to existing data, and whether it can be undone.

## Success, when users will notice the change

Propose a `## Success` checklist for any change a user, reader or customer will notice, before
Out of scope: one to three `- [ ]` lines in the same `checked by` forms, saying how to tell after
release whether it worked. A success measure printed from a framed problem is the first line: keep
its words and add how it is checked. Use the production origin in every command, and no local
script, so the whole line can be rehearsed on the preview; `wl plan approve` lists the lines that
cannot, and a protected preview is read with `preview-header`, so a command needs no secret. For a visible change with no Success check, say why under Out of scope. In HTML, remove
markup comments before matching text, or match an attribute or URL the change adds, such as a new
`href="/topics"` in the archive fetched with `curl -fsSL <url>`.

## Out of scope and Checks

Under Out of scope, list what the change deliberately does not do, with a short reason. Under Checks,
list those that `wl plan start` printed and any new test. Other commands go in a criterion.

Ask about the person's choices before writing. The approved spec can be built without the conversation.

## Example

```markdown
---
slug: collapse-title-spaces
type: fix
status: draft
difficulty: easy
---
# Collapse repeated spaces in titles

## Goal
Titles never show repeated spaces.

## Context
`title()` in `src/titles.js` trims titles but keeps inner spaces, so pasted titles show gaps.
Why easy: one function changes, and its tests exist.

## Acceptance criteria
- [ ] `'a  b'` becomes `'a b'` — checked by test "collapses inner spaces"
- [ ] Titles already clean are returned unchanged — checked by test "keeps clean titles"
- [ ] Lint and tests pass — checked by command "npm run check"

## Out of scope
- Changing titles already stored: they are cleaned when read.

## Checks
npm run check, with the two new tests in `src/titles.test.js`.

## Open questions
```
