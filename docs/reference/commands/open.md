<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl open**

# wl open

Show where a piece of work is, open it, or take its document out.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl open](#wl-open)
- [wl open --print](#wl-open---print)
- [wl open --to](#wl-open---to)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl open

Say in which folder a piece of work is, and where its code is.

```text
wl open <slug> [--editor] [--json]
```

| Option | What it does |
| --- | --- |
| `--editor` | Open both with the command of VISUAL or EDITOR. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/open@1`.

```text
$ wl open clear-dates
Work: ~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates
Checkout: ~/.wholeloop/projects/dates-5b0e7c91d2/worktrees/clear-dates
```

## wl open --print

Print its document: the spec, the brief, the framed problem or the goal.

```text
wl open <slug> --print
```

| Option | What it does |
| --- | --- |
| `--print` | Write the document and nothing else, for another program. |

```text
$ wl open clear-dates --print
# Show dates as day, month and year

## Goal
Everybody reads the date of an invoice the same way.

## Context
dates.js returns the day as it is stored.

## Acceptance criteria
- [ ] The month has its name — checked by test "the month has its name"
- [ ] An invoice is easy to read — checked by the person

## Success
- [ ] Few people ask about a date — checked by metric "questions-about-dates" at most 2

## Rollout
Flag: flag.new-dates

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 25% | always | always | none |
| 100% | always | always | none |

## Out of scope
- Other languages.

## Checks
node --test

## Open questions
```

## wl open --to

Copy its document to a file of your repository.

```text
wl open <slug> --to <file> [--json]
```

| Option | What it does |
| --- | --- |
| `--to <file>` | The new file. wl never writes over one that exists. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/open@1`.

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl log](log.md) · [All the pages](../../pages.md) · [wl cost →](cost.md)
