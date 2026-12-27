<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Release a change**

# Release a change

You get release notes made of what was proven, and the change reaches people as fast as you decide.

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
| Command | [`wl release`](../reference/commands/release.md) and [`wl rollout`](../reference/commands/rollout.md) |
| Skill | `/wl-rollout` in Claude Code, `$wl-rollout` in Codex, `@wl-rollout` in OpenCode |
| Reads | The merge, the state of the deployment and, with a rollout, the flag and its numbers |
| Leaves | Release notes, and a record of who could see the change and since when |
| You decide | Each step to more people, and each message that is sent |

## When to use it, and when not to

Use `wl release` after every merge. It takes a moment, and what the change did can only be measured from there.

Use a rollout when a mistake would reach many people and you have a feature flag. A correction that everybody needs
today does not need one.

## How it works

```mermaid
flowchart TB
  merge{{You merge it}} --> notes[wl records it and writes the notes]:::ship
  notes -- without a rollout --> all[(Everybody has it)]
  notes -- with a rollout --> read[wl reads the flag and the numbers]:::ship
  read --> you{{You decide the step}}
  you -- widen --> set{{You change the flag}}
  set --> read
  you -- hold --> read
  you -- roll back --> set
  you -- 100% reached --> all
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef ship fill:#dcfce7,stroke:#15803d,color:#052e16
```

1. You merge the pull request. `wl release` reads that merge and writes the notes.
2. Without a rollout, that is all. `wl clean` removes the local build.
3. With one, the plan has a table of steps, and each step says what has to be true to enter and to leave it.
4. `wl rollout` reads the flag and the numbers, and says whether the next step is allowed. You decide.
5. You change the flag, and `wl rollout <slug> --applied` reads it back. A step counts only when the flag says it.

`wl` prepares the change of the flag and the messages, and does not send them. A
[policy](../guides/release-alone.md) can take the steps, and never sends a message.

## Example

In Claude Code. The words of a model change from one time to another:

> **You:** `/wl-rollout 980d878 The flag is flag.total-first, at 0% now. First 25% of the customers, then 100%, with no
> guardrail.`
>
> **Claude:** […] that takes one thing only you know. **What was writing the total first meant to achieve?** […]
>
> **You:** Yes to the steps. Customers find what they have to pay without reading the lines; I check that myself.
>
> **Claude:** […] **Is this right?** A "yes" is enough, and then I'll read the current exposure.
>
> **You:** Yes.
>
> **Claude:** `flag.total-first` is at **0%**, which `wl` reports as observed. That matches what you told me. […] **Widen to
> 25%, hold, or roll back? And why?** […] After you decide to widen, I'll give you the flag change to make; you apply it
> yourself.

In a terminal:

```text
$ wl release clear-dates
# feat(dates): name the month

Everybody reads the date of an invoice the same way.

Merged as 9f2c41b on 2026-12-07: https://github.com/example/dates/pull/1
…
## Verified by wl
- The month has its name — test "the month has its name" passed in test; test "the month has its
  name" fails without the change, passes with it
…
$ wl rollout clear-dates
Rollout: flag.new-dates at 0%, widen, hold or roll back (observed).
- entry: always · met (declared by the person)
```

This is the table of that plan. [The formats of the documents](../reference/documents.md#a-rollout) explains each column:

```markdown
## Rollout
Flag: flag.new-dates

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 25% | always | always | none |
| 100% | always | always | none |
```

## Options that matter

| Option or setting | What it changes |
| --- | --- |
| `--decision widen --note "<why>"` | Records your step to more people. Also `hold` and `rollback` |
| `--applied` | Reads the flag back after you changed it |
| `--exposure <percent>` | You say the number, when no command can read the flag |
| `wl config bind flag.<name>` | [The command that reads your flag](../extending/metrics-and-flags.md) |

All of them: [`wl rollout`](../reference/commands/rollout.md) and [`wl release`](../reference/commands/release.md).

## What can go wrong

| Message | What to do |
| --- | --- |
| `… is still open.` | Merge the pull request first |
| `The approved plan has no rollout.` | There is nothing to do step by step. Go on with [what it did](learn.md) |
| `Cannot widen. …` | The message says which number or condition is missing. Wait, or hold and look |
| `Exposure moved outside a recorded step: read …` | Somebody changed the flag. Accept it with `--decision adopt`, or undo it with `--decision restore` |
| `The prepared step needs …, and the read-back was …` | The flag does not say the new number yet. Change it, then run `--applied` again |

<!-- navigation: npm run docs writes it -->

---

[← Open a pull request](pull-request.md) · [All the pages](../pages.md) · [Learn from a change →](learn.md)
