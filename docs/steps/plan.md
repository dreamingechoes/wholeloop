<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Plan a change**

# Plan a change

You get a short spec with criteria that can be checked, and nothing is built until you approve it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [At a glance](#at-a-glance)
- [When to use it, and when not to](#when-to-use-it-and-when-not-to)
- [How it works](#how-it-works)
- [Example](#example)
- [Options that matter](#options-that-matter)
- [What can go wrong](#what-can-go-wrong)
<!-- end of the contents -->

## At a glance

| | |
| --- | --- |
| Command | [`wl plan`](../reference/commands/plan.md) |
| Skill | `/wl-plan` in Claude Code, `$wl-plan` in Codex, `@wl-plan` in OpenCode |
| Reads | Your idea, an issue, a [brief](research.md) or a [problem](frame.md), and the code that it touches |
| Leaves | `spec.md`, with the goal, up to seven criteria and what stays out |
| You decide | Whether that is what you want. Only your own words approve it |

## When to use it, and when not to

Use it for every change that you want `wl` to build. The plan is where a misunderstanding is cheap.

Do not use it to propose a branch that you already wrote: [open its pull request](pull-request.md#a-branch-that-you-wrote).
When the idea needs several changes, [split it](../guides/initiatives.md).

## How it works

```mermaid
flowchart TB
  idea{{You bring an idea}} --> read(Read the code and ask):::think
  read --> write(Write the spec):::think
  write --> check[wl checks each criterion]
  check -- cannot be checked --> write
  check -- complete --> you{{You approve it}}
  you -- change this --> write
  you -- yes --> spec[(The approved spec)]
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef think fill:#dbeafe,stroke:#1d4ed8,color:#0b1f4d
```

1. You say what you want. The model reads the code, and asks what your idea leaves open.
2. It writes the spec. Each criterion says how it is checked: a test, a command, the running app or a person.
3. `wl plan check` refuses a criterion that nobody could check, and shows what you would approve.
4. You read it, ask for changes or approve it. `wl` records exactly the text that you saw.
5. If the text changes later, it needs your approval again.

## Example

In Claude Code. The words of a model change from one time to another:

> **You:** `/wl-plan Show the dates of an invoice as 7 December 2026, with the slug clear-dates`
>
> **Claude:** The spec is ready for your approval: […]
>
> - **Assumption:** the input is always a valid `YYYY-MM-DD` string. […]
> - **Decisions I made for you:** month names are in English and the day has no leading zero. Handling missing or malformed
>   dates is out of scope.
> - **Criterion to look at:** the date must not shift by a day in time zones behind or ahead of UTC.
> - **Open questions:** none.
>
> […] Do you approve the spec, or do you want changes?
>
> **You:** Yes, I approve it.
>
> **Claude:** The spec for `clear-dates` is approved. The next step is to build it with `/wl-build clear-dates`, now or
> whenever you like.

In a terminal:

```text
$ wl plan start clear-dates "Show dates as day, month and year"
Spec: ~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates/spec.md
…
Branch: feat/clear-dates
Checks: test (node --test --test-reporter=spec)
…
$ wl plan check clear-dates
…
Goal: Everybody reads the date of an invoice the same way.
Criteria:
1. The month has its name — checked by test "the month has its name"
2. An invoice is easy to read — checked by the person
…
$ wl plan approve clear-dates
Approved by the person: clear-dates. Next: build it now with /wl-build clear-dates.
…
```

These are the four ways to check a criterion:

```markdown
- [ ] `'a  b'` becomes `'a b'` — checked by test "collapses repeated spaces"
- [ ] Data stays out of git — checked by command "git check-ignore data/transactions.json"
- [ ] The archive lists the new topic — checked by app command `curl -fsS "$WHOLELOOP_APP_URL/archive" | grep -q Topics`
- [ ] The date and the reading time fit on one line — checked by the person at 375px width
```

[The formats of the documents](../reference/documents.md#a-spec) has every section, and how to name several checks.

## Options that matter

| Option or setting | What it changes |
| --- | --- |
| `--issue <n>` | Starts from an issue, and keeps its criteria word for word |
| `--from <brief>` or `--from <problem>` | Starts from what is known |
| `--after <slug>` | Continues or takes back a released change, with its numbers in view |
| `plan-minimum 8` | Other readers [review the spec](../guides/angles.md#review-a-spec) before you see it, until it is good enough |
| `spec-template` | [Your own sections](../guides/rules-and-templates.md#use-your-own-templates) |
| `plan-budget` | How many output tokens it can spend before it has to write |

All of them: [`wl plan`](../reference/commands/plan.md) and [the settings of plans](../reference/settings/plans.md).

## What can go wrong

| Message | What to do |
| --- | --- |
| `The spec at … is not written yet.` | Write it in that file. `wl open <slug>` shows where it is |
| `The plan has changed since it was shown for approval.` | Run `wl plan check <slug>` and read the new text before you approve it |
| `… is a framed problem: it is decided, not approved.` | Use `wl frame decide`, and then plan it with `--from` |
| `A spec named … already exists at …` | Choose another name, or go on with the one that is there |
| `… is not merged yet, and … comes after it.` | That slice waits for another one. `wl next` says which one can start |

<!-- navigation: npm run docs writes it -->

---

[← Frame a problem](frame.md) · [All the pages](../pages.md) · [Build a change →](build.md)
