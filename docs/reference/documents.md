<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **Formats of the documents**

# Formats of the documents

What `wl` reads in a spec, a PRD, a brief, a problem and a goal, for whoever writes one by hand.

All of them are Markdown. A section that does not apply says `N/A — <reason>`. The [templates](../guides/rules-and-templates.md#use-your-own-templates)
of your team can add sections and change their order, and keep the ones that `wl` reads. `wl template spec` prints the
one in force.

<!-- contents: npm run docs writes them -->
## Table of contents

- [A brief](#a-brief)
- [A problem](#a-problem)
- [A spec](#a-spec)
- [A summary](#a-summary)
- [A PRD](#a-prd)
- [A measurement plan](#a-measurement-plan)
- [A rollout](#a-rollout)
- [A goal](#a-goal)
<!-- end of the contents -->

## A brief

| Section | What it has |
| --- | --- |
| `## Question` | What was asked |
| `## Answer` | What the findings say, and how sure |
| `## Findings` | One item for each fact, with its place after `Source:` |
| `## Unknowns` | What nobody could find |

A source written as `path:line` or `path:from-to` has to exist in the repository. Other sources are accepted as they are.

## A problem

| Section | What it has |
| --- | --- |
| `## Problem` | What is wrong, and for whom |
| `## Owner` | Who decides, and who feels it |
| `## Evidence` | One item for each fact, with its place after `Source:` |
| `## Unknowns` | What nobody knows yet |
| `## Success measure` | How anybody can tell, after a release, that it is solved |

## A spec

`wl plan start` makes the file with its sections. Write over it, and keep the names:

```markdown
---
slug: clear-dates
---
# Show dates as day, month and year

## Goal
Everybody reads the date of an invoice the same way.

## Acceptance criteria
- [ ] The month has its name — checked by test "the month has its name"

## Checks
npm test

## Open questions
```

| Section | What it has | Needed |
| --- | --- | --- |
| `## Goal` | One or two sentences: what changes, and for whom | Yes |
| `## Context` | What exists today | No |
| `## Acceptance criteria` | Up to seven, each one with its check. Most changes need three or more | Yes |
| `## Success` | How to tell after the release that it worked, in the same form. Leave it out when nobody will look, because `N/A` is not read here | No |
| `## Out of scope` | What it does not do | No |
| `## Checks` | The commands that prove it, for whoever reads it. `wl` runs the ones of your settings | Yes |
| `## Open questions` | What is not decided. Leave it empty when there is nothing, because each line here is a question for you | No |
| `## Measurement plan`, `## Rollout`, `## Launch` | As in a [PRD](#a-prd) | No |

A criterion is one line and ends with its check:

| Form | When it is met |
| --- | --- |
| `checked by test "<name>"` | A test with that name passed in the checks. For a fix or a feature it also has to [fail without the change](evidence.md) |
| `checked by command "<command>"` | `wl` ran the command, and it ended with 0 |
| ``checked by app command `<command>` `` | The same, while `wl` keeps the app running at `$WHOLELOOP_APP_URL` |
| `checked by metric "<name>" <target>` | Only under Success: the number reached its [target](measures.md#targets) |
| `checked by the person` | You looked at it. Words after it say where, as in `at 375px width` |

Several checks go with "and": `checked by command "a" and command "b"`. A spec with nothing but `checked by the person` is
refused, and so are two criteria in one line.

The lines at the top have the `slug` and can have `difficulty: easy`, `normal` or `hard`, which
[chooses the model](../guides/models.md#choose-the-model-by-how-difficult-the-task-is) of the build. A `hard` one says why
in a line, as in `Why hard: two services must agree on the retry`.

## A summary

`wl build commit` puts it at the start of the pull request. `wl` writes the criteria, the checks and the review after it.

```markdown
An invoice showed the month as a number, and people read it as the day.

## What changes
- The month has its **name**, as in `7 December 2026`.

## How to try it
1. Open an invoice and look at its date.

## Alternatives rejected
- **Another format with numbers:** people of another country would still read it wrong.
```

The first paragraph has 500 characters at most. The last section can be left out, and no other heading is allowed.

## A PRD

An initiative has a goal, acceptance criteria and slices, and says how its result is measured and released:

| Section | What it has |
| --- | --- |
| `## Problem`, `## Hypothesis`, `## Who it is for` | What is wrong, what we believe that solves it, and for whom |
| `## Goal`, `## Acceptance` | As in a spec, for all the slices together |
| `## Measurement plan` | The [table of metrics](#a-measurement-plan) |
| `## Rollout`, `## Launch` | The [steps](#a-rollout), and who is told what |
| `## Risks`, `## Out of scope` | What can go wrong, and what it does not do |
| `## Scopes` | Two to four parts that are [released on their own](../guides/initiatives.md#release-it-in-parts). Most need none |
| `## Slices` | Two to seven changes, in order |

A slice is one line, and the lines under it are optional:

```markdown
- [ ] single-spaces (fix, after none): Titles show one space between words.
  Covers: acceptance 1, 2; instruments signup-rate; adds flag new-titles
  Why: Copied titles bring repeated spaces, and the list is hard to scan.
  Leaves out: Capital letters; punctuation.
  Risk: Titles inside code samples must keep their spaces.
```

Without `after`, a slice waits for the one before it. `after none` waits for nobody, and `after <slug>` for that one.
Inside the brackets there can also be its scope, as in `in email-signup`, and its difficulty.

## A measurement plan

```markdown
## Measurement plan
Checkpoints: D+7, D+30

| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| signup-rate | adoption | 2% (measured 2026-12-01 · weekly report) | up 20% | metric.signup-rate | one week | close Friday |
| form-errors | guardrail | none by construction | at most 5 | person: dashboard | one week | close Friday |
```

`Checkpoints: none` leaves out the dates of your settings. A baseline is a value with its origin, or one of these:

| Baseline | When |
| --- | --- |
| `measured <date> · <how>` | Somebody measured it, and says how |
| `inherited — <where>` | It comes from another plan or report |
| `unverified — <why>` | There is a number that nobody has proven |
| `none by construction` | Nothing existed before to measure |
| `not instrumented` | Nobody can read it yet. A slice has to make it readable |

## A rollout

```markdown
## Rollout
Flag: flag.new-titles

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 10% | always | checked by metric "form-errors" at most 5 | checked by metric "form-errors" at least 20 |
| 100% | 10% exit met | always | none |
```

| Column | What it says |
| --- | --- |
| Exposure | How many people see it in this step |
| Entry | What has to be true to start the step. `always` for nothing |
| Exit | What has to be true to go on |
| Rollback | What sends it back. `none` when nothing does |

Several conditions go with `and`, or in groups with `or`. A sentence without a metric is for you, and you answer it with
[`wl confirm`](commands/confirm.md).

`## Launch` has a table with the audiences, their channels and, if you want, a first draft of each `Message`.

## A goal

| Section | What it has |
| --- | --- |
| `## Goal` | The result, and why it matters |
| `## Measure` | One line `checked by metric`, then `Read: on each commit` or `Read: after each release`, and `Smallest gain:` |
| `## Guardrails` | What must not get worse, in the same form |
| `## Limits` | `Attempts:` and `Until:` |

An attempt at a goal is a spec with one more section, `## Expected gain`, that says how much the number should move and why.

<!-- navigation: npm run docs writes it -->

---

[← How a criterion is proven](evidence.md) · [All the pages](../pages.md) · [What counts as your decision →](decisions.md)
