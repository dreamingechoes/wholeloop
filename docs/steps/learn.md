<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Learn from a change**

# Learn from a change

> **In short.** The change has been in use for some days. You see what it did next to what it was for, and you decide:
> keep it, try again or remove it.

[Define](research.md) &nbsp;→&nbsp; [Build](build.md) &nbsp;→&nbsp; [Release](release.md) &nbsp;→&nbsp; **Learn**

<!-- contents: npm run docs writes them -->
## Table of contents

- [Why this step exists](#why-this-step-exists)
- [Do it](#do-it)
- [What it leaves](#what-it-leaves)
- [Situations that you will meet](#situations-that-you-will-meet)
- [From a terminal](#from-a-terminal)
- [Make it yours](#make-it-yours)
- [Questions](#questions)
<!-- end of the contents -->

## Why this step exists

Almost every change is judged on the day that it is merged, when nobody can know whether it helped. A month later nobody
goes back, because the next one is already here. That is how a product fills with things that nobody uses and nobody
dares to take out.

This step makes you go back once. It is short, because what to look at was written before, in the plan, when nobody had
an interest in the answer.

**Use it** when enough time has passed for the change to show its effect. **Do not use it** for something that nobody
can notice, such as an internal clean-up: release it and go on.

## Do it

### 1. Come back on the day

You do not have to remember it. `wl next` says when the date of a change arrives:

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-learn clear-dates` | `$wl-learn clear-dates` | `@wl-learn clear-dates` |

```mermaid
flowchart LR
  out[(Released)] --> read[wl reads the numbers and the checks]:::learn
  read --> you{{You decide}}
  you -- continue --> read
  you -- keep --> stays[(It stays)]
  you -- iterate or remove --> plan(Plan the next one):::think
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef think fill:#dbeafe,stroke:#1d4ed8,color:#0b1f4d
  classDef learn fill:#fef3c7,stroke:#b45309,color:#451a03
```

### 2. Look at what only you can see

It reads what a program can read. The rest it asks you for. This is a part of a real session in Claude Code. We cut some
lines, and a model does not say it twice in the same way:

> `clear-dates` is now recorded as released (merged as `285a246`, PR #1). One check is yours before you decide.
>
> Open a real invoice and compare its date with the day it was issued.
>
> **Then tell me:** what you saw on the invoice, and your decision, and why.
>
> I have no recommendation yet, since nobody has reported what a real invoice shows.

Do look. *It should be fine* is what the plan already said.

### 3. Decide, and say why

| You answer | It means | What happens |
| --- | --- | --- |
| *Keep it* | It did what it was for | It stays. If it had a flag, you get a proposal to remove it |
| *Iterate* | It helped, but not enough or in another way | The [plan](plan.md) of the next one starts, with these numbers in it |
| *Remove it* | It did not help, or made something worse | The plan that takes it out starts |
| *Continue* | It is early | It asks you again on the next date |

In that session, the answer was *I opened three invoices from today and they show 27 December 2026. Keep it, it did what
we wanted*, and Claude Code ended like this:

> I recorded **keep** for `clear-dates`, with your reason "It did what we wanted". Your check is recorded as met: three
> invoices from today show 27 December 2026.

## What it leaves

- **Each number, before and after**, with its target and who said it: a program, a tool of your client or a person.
- **Your decision and your reason.** A plan that comes from it starts with both.
- **What repeats.** With several changes, `wl lessons` shows it, such as a check that is always forgotten.
  [What repeats](../guides/lessons.md).

What to look at is in the plan, under *Success*. It can be a check, a person or a number with its target:

```markdown
## Success
- [ ] Few questions about dates — checked by metric "questions-about-dates" at most 2
```

`wl pr` reads the numbers before the merge, so that there is something to compare with.
[How a result is measured](../reference/measures.md) explains where a number can come from.

## Situations that you will meet

**The number moved, and you do not know whether it was this change.** Say so in your reason. Two changes on the same day
cannot be told apart by one number. The next time, release them on different days or behind a flag.

**Nobody read the number before the merge.** It is late for that one. Decide with what you have, and connect the number
for the next change: [Connect metrics and flags](../extending/metrics-and-flags.md).

**You like it, and the number says no.** Ask for
[the case against keeping it](../reference/decisions.md#hear-the-other-side-first) before you decide.

**It brought new errors.** `wl learn clear-dates --errors` shows the ones that did not exist before.
[Take care of a launch](../guides/launch.md#see-the-new-errors).

### A change that was not built with wl

Name what was done and what it was for. Then everything else works:

```text
$ wl learn start price-page --since 2026-12-01 "People find our prices"
Change: none with a commit. Since 2026-12-01, declared by the person.
Not built with wl: no criteria, checks or approval were recorded.
Outcome: ~/.wholeloop/projects/dates-5b0e7c91d2/work/price-page/outcome.md
Next: write its Success checks with the person, then run wl learn price-page
```

Use `--change <pull request>` in place of `--since` when there is one. `wl rollout start` does the same for its flag.

## From a terminal

Say the number that you read, and see everything together:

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

Then record what you decide:

```sh
wl learn clear-dates --decision keep --note "It did what we wanted"
```

[All the options of `wl learn`](../reference/commands/learn.md).

## Make it yours

| You want | Do this |
| --- | --- |
| A number that is read by a program | `wl config bind metric.<name>`, with [where it comes from](../reference/measures.md#where-a-number-comes-from) |
| The same dates for all your changes | `wl config set checkpoints D+7,D+30` |
| The case against your decision | `wl learn clear-dates --against keep` |
| The next task in your tracker | `wl learn clear-dates --next-task` shows it, and `--create` sends it |

[All the settings of plans](../reference/settings/plans.md).

## Questions

**When is it enough time?** When the people who would notice have used it. For something of every day, a week. For an
invoice, a month.

**Can it decide by itself?** Only with a [policy](../guides/release-alone.md) that says so, and only when the numbers
are clear. If they are not, it waits for you.

**What if I do not answer?** Nothing breaks. The change stays where it is, and `wl next` keeps asking.

| When it says | Do this |
| --- | --- |
| `… is not released yet.` | Run `wl release <name>` after the merge |
| `Timed out waiting for deployment of …. Success checks did not run.` | Run it again when the deployment ends, or add `--no-wait` |
| `The person has unconfirmed Success checks.` | Look at each one and use `wl confirm`, or say in the note why nobody looked |
| `Keeping this flagged change needs a verified step at full exposure.` | Finish the [rollout](release.md) first |
| `A baseline is read before the change merges.` | It is late for that number. Read the current one, and decide without a comparison |

<!-- navigation: npm run docs writes it -->

---

[← Release a change](release.md) · [All the pages](../pages.md) · [Follow the work →](../guides/follow-the-work.md)
