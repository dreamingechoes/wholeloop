<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Learn from a change**

# Learn from a change

You get what the change did, next to what it was for, and a decision: keep it, try again or remove it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [At a glance](#at-a-glance)
- [When to use it, and when not to](#when-to-use-it-and-when-not-to)
- [How it works](#how-it-works)
- [Example](#example)
- [A change that was not built with wl](#a-change-that-was-not-built-with-wl)
- [Options that matter](#options-that-matter)
- [What can go wrong](#what-can-go-wrong)
<!-- end of the contents -->

## At a glance

| | |
| --- | --- |
| Command | [`wl learn`](../reference/commands/learn.md) |
| Skill | `/wl-learn` in Claude Code, `$wl-learn` in Codex, `@wl-learn` in OpenCode |
| Reads | The `Success` checks of the spec, its metrics and the new errors since the release |
| Leaves | Each number before and after, and your decision with its reason |
| You decide | `keep`, `iterate` or `remove`, or `continue` until the next date |

## When to use it, and when not to

Use it when enough time has passed for the change to show its effect. `wl next` says when a date of the plan arrives.

It also works for [something that was not built with `wl`](#a-change-that-was-not-built-with-wl).

Do not use it for a change that nobody can notice, such as an internal clean-up. Release it and go on.

## How it works

```mermaid
flowchart LR
  out[(Released)] --> wait[wl waits for the date]:::learn
  wait --> read[wl reads the numbers and the checks]:::learn
  read --> you{{You decide}}
  you -- continue --> wait
  you -- keep --> end1[(It stays)]
  you -- iterate --> plan(Plan the next one):::think
  you -- remove --> plan
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef think fill:#dbeafe,stroke:#1d4ed8,color:#0b1f4d
  classDef learn fill:#fef3c7,stroke:#b45309,color:#451a03
```

1. The spec says how to know that it worked, under `Success`. A plan can also have a table of metrics and dates.
2. `wl pr` reads the numbers before the merge, so that there is something to compare with.
3. After the release, `wl learn` runs the checks and reads the numbers again.
4. You see both, with who said each one: a command, a tool of your client or a person.
5. You decide. To iterate or to remove starts another plan, with these numbers in it.

## Example

In Claude Code. The words of a model change from one time to another:

> **You:** `/wl-learn clear-dates`
>
> **Claude:** `clear-dates` is now recorded as released (merged as `285a246`, PR #1). One check is yours before you decide.
> […] Open a real invoice and compare its date with the day it was issued. […]
>
> **Then tell me:** what you saw on the invoice, and your decision, and why […]
>
> I have no recommendation yet, since nobody has reported what a real invoice shows. […]
>
> **You:** I opened three invoices from today and they show 27 December 2026. Keep it, it did what we wanted.
>
> **Claude:** I recorded **keep** for `clear-dates`, with your reason "It did what we wanted". Your check is recorded as met:
> three invoices from today show 27 December 2026.

In a terminal, with a number that a person reads:

```text
$ wl learn clear-dates --metric questions-about-dates --value 1
questions-about-dates: no baseline (waiting · person), 1 now (declared by the person · person):
target at most 2, met
$ wl learn clear-dates --no-wait
…
Success:
  ✓ Few people ask about a date: metric questions-about-dates met its target at most 2
Next: ask the person whether to keep the change, iterate on it or remove it, then run
wl learn clear-dates --decision <keep|iterate|remove> --note "<why>"
```

## A change that was not built with wl

Name what was done and what it was for. Then the same commands work:

```text
$ wl learn start price-page --since 2026-12-01 "People find our prices"
Change: none with a commit. Since 2026-12-01, declared by the person.
Not built with wl: no criteria, checks or approval were recorded.
Outcome: ~/.wholeloop/projects/dates-5b0e7c91d2/work/price-page/outcome.md
Next: write its Success checks with the person, then run wl learn price-page
```

Use `--change <pull request>` instead of `--since` when there is one. `wl rollout start` does the same for its flag.

## Options that matter

| Option or setting | What it changes |
| --- | --- |
| `wl config bind metric.<name>` | [Where a number is read](../reference/measures.md#where-a-number-comes-from): a command, a tool or a person |
| `checkpoints` | The dates of every plan that does not say its own, as in `D+7, D+30` |
| `--against keep` | Another reader writes [the case against that decision](../reference/decisions.md#hear-the-other-side-first) |
| `--errors` | Shows [the new errors](../guides/launch.md#see-the-new-errors) since the release |
| `--next-task` | Shows the task that follows from the decision, and `--create` sends it |

All of them: [`wl learn`](../reference/commands/learn.md) and [how a result is measured](../reference/measures.md).

## What can go wrong

| Message | What to do |
| --- | --- |
| `… is not released yet.` | Run `wl release <slug>` after the merge |
| `Timed out waiting for deployment of …. Success checks did not run.` | Run it again when the deployment ends, or add `--no-wait` |
| `The person has unconfirmed Success checks.` | Look at each one and use `wl confirm`, or say in the note why nobody looked |
| `Keeping this flagged change needs a verified step at full exposure.` | Finish the [rollout](release.md) first |
| `A baseline is read before the change merges.` | It is late for that number. Read the current one, and decide without a comparison |

Without a slug, `wl lessons` and the skill show [what repeats](../guides/lessons.md) in all your changes.

<!-- navigation: npm run docs writes it -->

---

[← Release a change](release.md) · [All the pages](../pages.md) · [Follow the work →](../guides/follow-the-work.md)
