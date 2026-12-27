<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl learn**

# wl learn

Check whether a released change succeeded, and record the decision.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl learn](#wl-learn)
- [wl learn start](#wl-learn-start)
- [wl learn --against](#wl-learn---against)
- [wl learn --rehearse](#wl-learn---rehearse)
- [wl learn --metric](#wl-learn---metric)
- [wl learn --board](#wl-learn---board)
- [wl learn --errors](#wl-learn---errors)
- [wl learn --error](#wl-learn---error)
- [wl learn --next-task](#wl-learn---next-task)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl learn

Run the success checks of a released change, and record what you decide about it.

```text
wl learn <slug> [--no-wait] [--decision continue|keep|iterate|remove] [--note "<why>"] [--json]
```

| Option | What it does |
| --- | --- |
| `--no-wait` | Run the checks now, without waiting for the deployment. |
| `--decision continue\|keep\|iterate\|remove` | What you decide. continue waits for the next reading that the plan has. |
| `--note "<why>"` | Why. A definition that changes needs it too. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/learn@1`.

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

## wl learn start

Follow the result of a change that was built without wl.

```text
wl learn start <slug> --change <pull request|commit> | --since <date> "<what it was for>" [--json]
```

| Option | What it does |
| --- | --- |
| `--change <pull request\|commit>` | The pull request, its address, or a commit of the default branch. |
| `--since <date>` | The day when a change without a commit was done, as in 2027-01-31. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/outcome-start@1`.

```text
$ wl learn start price-page --since 2026-12-01 "People find our prices"
Change: none with a commit. Since 2026-12-01, declared by the person.
Not built with wl: no criteria, checks or approval were recorded.
Outcome: ~/.wholeloop/projects/dates-5b0e7c91d2/work/price-page/outcome.md
Next: write its Success checks with the person, then run wl learn price-page
```

## wl learn --against

Hear the case against a decision before you take it.

```text
wl learn <slug> --against keep|iterate|remove [--json]
```

| Option | What it does |
| --- | --- |
| `--against keep\|iterate\|remove` | The decision that you are about to take. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/case-against@1`.

## wl learn --rehearse

Run the success checks before the merge, on the preview of the pull request.

```text
wl learn <slug> --rehearse [--json]
```

| Option | What it does |
| --- | --- |
| `--rehearse` | Run them on the preview. It records no decision. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/learn@1`.

## wl learn --metric

Record a number that only you can read, before or after the release.

```text
wl learn <slug> [--baseline]
         [--metric <name> --value "<number or no data>" | --redefine <name> --note "<why>"] [--json]
```

| Option | What it does |
| --- | --- |
| `--baseline` | The value is from before the change. |
| `--metric <name>` | The metric, as the plan names it. It needs --value. |
| `--value "<number or no data>"` | What it is, with its unit, or no data. |
| `--redefine <name>` | The metric whose definition you changed on purpose. It needs --note. |
| `--note "<why>"` | Why. A definition that changes needs it too. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/learn@1`.

```text
$ wl learn clear-dates --metric questions-about-dates --value 1
questions-about-dates: no baseline (waiting · person), 1 now (declared by the person · person):
target at most 2, met
```

## wl learn --board

Prepare a board with the numbers of the launch.

```text
wl learn <slug> --board [--create | --at <url>] [--json]
```

| Option | What it does |
| --- | --- |
| `--board` | Show the board. With --create, send it to the tool that you connected. |
| `--create` | Send it. Without it, wl only shows it. |
| `--at <url>` | The address of the board, when you made it by hand. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/board@1`.

## wl learn --errors

List the errors that are new since the release.

```text
wl learn <slug> --errors [--json]
```

| Option | What it does |
| --- | --- |
| `--errors` | Read them from the place that you connected. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/learn@1`.

## wl learn --error

Take an error off that list, because it is not from this change.

```text
wl learn <slug> --error <id> --known --note "<why>" [--json]
```

| Option | What it does |
| --- | --- |
| `--error <id>` | The error, by the id of the list. |
| `--known` | It was there before, or it comes from something else. |
| `--note "<why>"` | Why. A definition that changes needs it too. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/learn@1`.

## wl learn --next-task

Show the task that follows a decision to iterate or to remove.

```text
wl learn <slug> --next-task [--create] [--json]
```

| Option | What it does |
| --- | --- |
| `--next-task` | Show it. With --create, send it to where your tasks are. |
| `--create` | Send it. Without it, wl only shows it. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/learn-task@1`.

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | A success check did not pass. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl rollout](rollout.md) · [All the pages](../../pages.md) · [wl lessons →](lessons.md)
