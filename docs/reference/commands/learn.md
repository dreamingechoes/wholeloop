<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl learn**

# wl learn

> **In short.** Compares what a change did with what it was for, and records what you decide: keep it, try again or
> remove it.

<!-- generated: usage -->

```text
wl learn
wl learn start
wl learn --against
wl learn --rehearse
wl learn --metric
wl learn --board
wl learn --errors
wl learn --error
wl learn --next-task
```

**Class:** [provisional](../stability.md)

<!-- end: usage -->

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you use it](#when-you-use-it)
- [In your client](#in-your-client)
- [In a terminal](#in-a-terminal)
- [Options](#options)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## When you use it

| You want | Run |
| --- | --- |
| To decide about a change that people already have | `/wl-learn`, in your client |
| To give a number that only you can read | `wl learn <name> --metric` |
| To hear the best case against your decision | `wl learn <name> --against` |
| To try the checks before the merge | `wl learn <name> --rehearse` |
| To see its new errors | `wl learn <name> --errors` |
| To judge something that `wl` did not build | `wl learn start` |

## In your client

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-learn clear-dates` | `$wl-learn clear-dates` | `@wl-learn clear-dates` |

Without a name, the skill shows [what repeats](../../guides/lessons.md) in all your changes.

## In a terminal

**Give a number that you read:**

```text
$ wl learn clear-dates --metric questions-about-dates --value 1
questions-about-dates: no baseline (waiting · person), 1 now (declared by the person · person):
target at most 2, met
```

**See everything together:**

```text
$ wl learn clear-dates --no-wait
Checked by the person: An invoice is easy to read — checked by the person (met). I read three
questions-about-dates: no baseline (waiting · person), 1 now (declared by the person · person):
target at most 2, met
Success:
  ✓ Few people ask about a date: metric questions-about-dates met its target at most 2
Next: ask the person whether to keep the change, iterate on it or remove it, then run
wl learn clear-dates --decision <keep|iterate|remove> --note "<why>"
```

**Decide:**

```text
$ wl learn clear-dates --decision keep --note "It did what we wanted"
Checked by the person: An invoice is easy to read — checked by the person (met). I read three
questions-about-dates: no baseline (waiting · person), waiting now (unavailable · person): target at
most 2, unverified
  the inbox of support
Success:
  ? Few people ask about a date: metric questions-about-dates: waiting
Recorded: keep. Reason: It did what we wanted
Flag removal proposal: ~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates/remove-flag.md
(prepared).
```

**Something that `wl` did not build:**

```text
$ wl learn start price-page --since 2026-12-01 "People find our prices"
Change: none with a commit. Since 2026-12-01, declared by the person.
Not built with wl: no criteria, checks or approval were recorded.
Outcome: ~/.wholeloop/projects/dates-5b0e7c91d2/work/price-page/outcome.md
Next: write its Success checks with the person, then run wl learn price-page
```

## Options

<!-- generated: options -->

### wl learn

Run the success checks of a released change, and record what you decide about it.

```text
wl learn <slug> [--no-wait] [--decision continue|keep|iterate|remove] [--note "<why>"] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--no-wait` | Run the checks now, without waiting for the deployment. | The deployment is slow, or your host does not tell when it ends |
| `--decision continue\|keep\|iterate\|remove` | What you decide. continue waits for the next reading that the plan has. | You looked, and you know |
| `--note "<why>"` | Why. A definition that changes needs it too. | Always with a decision |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/learn@1`.

### wl learn start

Follow the result of a change that was built without wl.

```text
wl learn start <slug> --change <pull request|commit> | --since <date> "<what it was for>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--change <pull request\|commit>` | The pull request, its address, or a commit of the default branch. | The change has one |
| `--since <date>` | The day when a change without a commit was done, as in 2027-01-31. | It has none |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/outcome-start@1`.

### wl learn --against

Hear the case against a decision before you take it.

```text
wl learn <slug> --against keep|iterate|remove [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--against keep\|iterate\|remove` | The decision that you are about to take. | You like the change, and that is a reason to doubt |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/case-against@1`.

### wl learn --rehearse

Run the success checks before the merge, on the preview of the pull request.

```text
wl learn <slug> --rehearse [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--rehearse` | Run them on the preview. It records no decision. | There is a preview, and nobody has the change yet |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/learn@1`.

### wl learn --metric

Record a number that only you can read, before or after the release.

```text
wl learn <slug> [--baseline]
         [--metric <name> --value "<number or no data>" | --redefine <name> --note "<why>"] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--baseline` | The value is from before the change. | You read the number before the merge |
| `--metric <name>` | The metric, as the plan names it. It needs --value. | Always: it says which number |
| `--value "<number or no data>"` | What it is, with its unit, or no data. | Always. *No data* is an answer too |
| `--redefine <name>` | The metric whose definition you changed on purpose. It needs --note. | You count it in another way now, and on purpose |
| `--note "<why>"` | Why. A definition that changes needs it too. | With `--redefine`, or when the number needs an explanation |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/learn@1`.

### wl learn --board

Prepare a board with the numbers of the launch.

```text
wl learn <slug> --board [--create | --at <url>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--board` | Show the board. With --create, send it to the tool that you connected. | Several people follow the numbers |
| `--create` | Send it. Without it, wl only shows it. | You looked at it, and want it there |
| `--at <url>` | The address of the board, when you made it by hand. | You made the board yourself |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/board@1`.

### wl learn --errors

List the errors that are new since the release.

```text
wl learn <slug> --errors [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--errors` | Read them from the place that you connected. | You want to know what broke since the release |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/learn@1`.

### wl learn --error

Take an error off that list, because it is not from this change.

```text
wl learn <slug> --error <id> --known --note "<why>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--error <id>` | The error, by the id of the list. | You looked at one of them |
| `--known` | It was there before, or it comes from something else. | This change did not bring it |
| `--note "<why>"` | Why. A definition that changes needs it too. | Always with `--known` |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/learn@1`.

### wl learn --next-task

Show the task that follows a decision to iterate or to remove.

```text
wl learn <slug> --next-task [--create] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--next-task` | Show it. With --create, send it to where your tasks are. | You decided to iterate or to remove, and somebody else will do it |
| `--create` | Send it. Without it, wl only shows it. | You looked at it, and want it in your tracker |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/learn-task@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | A success check did not pass. | Look at the check that failed. The change may not be out yet, or it does not do what it should |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Learn from a change](../../steps/learn.md) · [How a result is measured](../measures.md) ·
[Follow a launch](../../guides/launch.md)

<!-- navigation: npm run docs writes it -->

---

[← wl rollout](rollout.md) · [All the pages](../../pages.md) · [wl lessons →](lessons.md)
