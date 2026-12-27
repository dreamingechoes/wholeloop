<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Frame a problem**

# Frame a problem

You get a problem written on one page, and a decision: go ahead, wait or leave it.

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
| Command | [`wl frame`](../reference/commands/frame.md) |
| Skill | `/wl-frame` in Claude Code, `$wl-frame` in Codex, `@wl-frame` in OpenCode |
| Reads | What you tell it, and a [brief](research.md) when there is one |
| Leaves | `problem.md`, with the problem, its owner, the evidence, the unknowns and how to know that it is solved |
| You decide | Whether it is worth solving: `go`, `hold` or `drop` |

## When to use it, and when not to

Use it when somebody asks for a solution and nobody has said what is wrong, for whom, or how much it matters.

Do not use it for a small correction that everybody understands. [Plan it](plan.md) directly.

## How it works

```mermaid
flowchart TB
  tell{{You name a problem}} --> write(Write it with its evidence):::think
  write --> check[wl looks for a source in each evidence]
  check -- one is missing --> write
  check -- all there --> decide{{You decide}}
  decide -- go --> plan(Plan it):::think
  decide -- hold --> kept[(Kept, with your reason)]
  decide -- drop --> kept
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef think fill:#dbeafe,stroke:#1d4ed8,color:#0b1f4d
```

1. You name a problem. The model writes it from the evidence that you point to.
2. `wl` refuses to record a decision while a section is empty or an evidence has no source.
3. You decide, and say why in one line. The reason stays with the problem.
4. After `go`, the plan starts from this page: its measure of success becomes the one of the change.

## Example

In Claude Code. The words of a model change from one time to another:

> **You:** `/wl-frame People read 2026-12-07 on an invoice as the 12th of July and write to support. Support answered it nine
> times in November, says the inbox of support.`
>
> **Claude:** […] **Unknowns:**
> - Did a misreading ever cause more than a support reply, such as a late or wrong payment?
> - Is November typical? […]
>
> **Success measure:** support requests about misread invoice dates go from nine in November to none in a full month after
> release.
>
> **I recommend go.** […] **Do you choose go, hold or drop, and why?** I'll record your reason with the decision.
>
> **You:** Go. Support answers this every week.
>
> **Claude:** I recorded your go and started the plan, `unambiguous-invoice-dates` (a fix). Before I write the spec, I need
> two answers from you: […]

In a terminal:

```text
$ wl frame start unreadable-dates "People do not understand our dates"
Problem: ~/.wholeloop/projects/dates-5b0e7c91d2/work/unreadable-dates/problem.md
Sections: Problem, Owner, Evidence, Unknowns, Success measure
…
$ wl frame decide unreadable-dates go --note "Support answers this every week"
Go ahead with unreadable-dates: Support answers this every week
Next: plan it now with /wl-plan --from unreadable-dates <idea>, in this turn, up to its approval.
```

## Options that matter

| Option or setting | What it changes |
| --- | --- |
| `--from <brief>` | Starts from what a research found, with its sources |
| `--against go` | Another reader writes [the best case against that decision](../reference/decisions.md#hear-the-other-side-first) before you take it |
| `decision-against on` | The skill asks for that case by itself |
| `chain off` | After `go`, it does not go on with the plan |

All of them: [`wl frame`](../reference/commands/frame.md) and [the settings of plans](../reference/settings/plans.md).

## What can go wrong

| Message | What to do |
| --- | --- |
| `The problem cannot be decided yet:` | The list says what is missing. An evidence needs its place after `Source:` |
| `The problem at … is not written yet.` | Write it in that file, or ask the skill to do it |
| `… is on hold: …` | You tried to plan a problem that waits. Decide `go` first |
| `… was dropped: …` | Frame it again with another name if something changed |

<!-- navigation: npm run docs writes it -->

---

[← Research a question](research.md) · [All the pages](../pages.md) · [Plan a change →](plan.md)
