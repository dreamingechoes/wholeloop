<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Release a change**

# Release a change

> **In short.** You merged the change. `wl` writes its notes from what was proven, and, when you have a feature flag,
> goes with you from a few people to everybody. You decide each step.

[Define](research.md) &nbsp;→&nbsp; [Build](build.md) &nbsp;→&nbsp; **Release** &nbsp;→&nbsp; [Learn](learn.md)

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

*Merged* is the end for a tool that writes code, and the beginning for the people who will use it. From here nobody has
tests: there is a real person in front of a real invoice.

Two things go wrong at this point. Nobody writes down when the change arrived, so later nobody can say what it did. And
everybody gets it at the same time, so a mistake reaches everybody too.

**Record the release** after every merge. It takes a moment. **Go in steps** when a mistake would reach many people and
you have a feature flag. A correction that everybody needs today does not need steps.

## Do it

### 1. Record the merge

Merge the pull request, and tell the client in your own words, or run it in a terminal:

```text
I merged it. Record the release of clear-dates.
```

You get the notes, made from the plan and its evidence:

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
```

Without a flag, that is all. In some days, [look at what it did](learn.md).

### 2. With a flag, open the rollout

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-rollout clear-dates` | `$wl-rollout clear-dates` | `@wl-rollout clear-dates` |

It reads how many people have it now, and the numbers that must not get worse. It also works for a change that `wl` did
not build: name the commit or the pull request, and say what the steps are.

This is a part of a real session in Claude Code. We cut some lines, and a model does not say it twice in the same way:

> `flag.total-first` is at **0%**, which `wl` reports as observed. That matches what you told me. **Widen to 25%, hold,
> or roll back? And why?** After you decide to widen, I'll give you the flag change to make; you apply it yourself.

*Observed* means that a program read it. When a person says the number, it says *declared*.

### 3. Decide the step

```mermaid
flowchart LR
  read[wl reads the flag and the numbers]:::ship --> you{{You decide the step}}
  you -- widen --> set{{You change the flag}}
  you -- hold --> read
  you -- roll back --> set
  set --> read
  you -- it is at 100% --> all[(Everybody has it)]
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef ship fill:#dcfce7,stroke:#15803d,color:#052e16
```

| You answer | What happens |
| --- | --- |
| *Widen. Nobody wrote to support* | It shows the change of the flag that you have to make |
| *Hold until Monday* | It is recorded, and the next look is the same question with new numbers |
| *Roll back. The total is wrong for two customers* | It shows how to go back, and keeps why |

### 4. Change the flag, and say it

You change it in your own tool. Then say *done*. `wl` reads the flag again, and the step counts only when the flag says
the new number.

### 5. Tell people, if you want

If the plan has messages, for example for your customers or for support, they are ready as drafts. `wl` never sends one.
Send it yourself, and say where and when.

## What it leaves

- **The notes** of the release: what changes, what was proven and what a person looked at.
- **When each group got it**, with the reason of each step. It is what [Learn](learn.md) compares with.
- **The drafts** of the messages, and which ones you sent.

The steps are a table in the plan. Ask for it when you [plan](plan.md): *behind a flag, first for 25%*.

```markdown
## Rollout
Flag: flag.new-dates

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 25% | always | always | none |
| 100% | always | always | none |
```

*Entry* is what has to be true before the step, *Exit* before the next one, and *Rollback* what sends it back.
[The formats of the documents](../reference/documents.md#a-rollout) explains each column.

## Situations that you will meet

**Something looks wrong at 25%.** Hold. It costs nothing, and the people who have it are few. If you are sure, roll back
first and look for the reason later.

**Somebody changed the flag without saying it.** `wl` sees that the number is another one and stops. Say whether the new
number is right, with `--decision adopt`, or go back to the recorded one, with `--decision restore`.

**No program can read your flag.** Say the number yourself: *it is at 25% now*. Better, connect it once:
[Connect metrics and flags](../extending/metrics-and-flags.md).

**The deployment is still running.** `wl` looks at it on your code host. Wait, or say that it does not have to.

**You want the steps to go on alone.** A policy can take them, one at a time and with the numbers in sight:
[Release without anybody watching](../guides/release-alone.md). It still sends no message.

## From a terminal

```text
$ wl rollout clear-dates
Rollout: flag.new-dates at 0%, widen, hold or roll back (observed).
- entry: always · met (declared by the person)
```

Record your step, change the flag, and have it read again:

```sh
wl rollout clear-dates --decision widen --note "Nobody wrote to support"
wl rollout clear-dates --applied
```

When everything is out, `wl clean clear-dates` removes the folder and the branch of the build. All the options:
[`wl release`](../reference/commands/release.md) and [`wl rollout`](../reference/commands/rollout.md).

## Make it yours

| You want | Do this |
| --- | --- |
| Your flag to be read by a program | `wl config bind flag.<name>`, with [the command that reads it](../extending/metrics-and-flags.md) |
| To say the number yourself, this time | `wl rollout clear-dates --exposure 25` |
| Rules of your own for the notes and the messages | [Write them in your repository](../guides/rules-and-templates.md) |

## Questions

**Does `wl` deploy?** No. Your deployment works as it does today. `wl` looks at it and records it.

**Does it change the flag?** Not when you are there. It says exactly what to change. Only a
[policy](../guides/release-alone.md) with that permission can.

**What if I forget to record it?** Do it when you remember. `wl next` tells you which merged changes are not recorded.

| When it says | Do this |
| --- | --- |
| `… is still open.` | Merge the pull request first |
| `The approved plan has no rollout.` | There is nothing to do step by step. Go on with [what it did](learn.md) |
| `Cannot widen. …` | The message says which number or condition is missing. Wait, or hold and look |
| `Exposure moved outside a recorded step: read …` | Somebody changed the flag. Accept it with `--decision adopt`, or undo it with `--decision restore` |
| `The prepared step needs …, and the read-back was …` | The flag does not say the new number yet. Change it, then run `--applied` again |

<!-- navigation: npm run docs writes it -->

---

[← Open a pull request](pull-request.md) · [All the pages](../pages.md) · [Learn from a change →](learn.md)
