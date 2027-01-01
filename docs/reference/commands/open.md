<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl open**

# wl open

> **In short.** Shows where the files of a piece of work are: its document and its folder.

<!-- generated: usage -->

```text
wl open
wl open --print
wl open --to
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

- You want to edit a plan by hand.
- You want to look at the code of a build, or run it, before you say yes.
- You want to copy a plan to another place.

## In your client

```text
Where is the plan of clear-dates? I want to edit it myself.
```

## In a terminal

**Where it is:**

```text
$ wl open clear-dates
Work: ~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates
Checkout: ~/.wholeloop/projects/dates-5b0e7c91d2/worktrees/clear-dates
```

**Read it here:**

```text
$ wl open clear-dates --print
# Show dates as day, month and year

## Goal
Everybody reads the date of an invoice the same way.

## Context
dates.js returns the day as it is stored.

## Acceptance criteria
- [ ] The month has its name — checked by test "the month has its name"
…
```

**Copy it to a file**, for example to attach it somewhere:

```text
$ wl open clear-dates --to clear-dates.md
Wrote clear-dates.md. It is yours to review and commit.
```

## Options

<!-- generated: options -->

### wl open

Say in which folder a piece of work is, and where its code is.

```text
wl open <slug> [--editor] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--editor` | Open both with the command of VISUAL or EDITOR. | You want to edit it now, and `VISUAL` or `EDITOR` says with what |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/open@1`.

### wl open --print

Print its document: the spec, the brief, the framed problem or the goal.

```text
wl open <slug> --print
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--print` | Write the document and nothing else, for another program. | You want to read it here, or send it to another program |

### wl open --to

Copy its document to a file of your repository.

```text
wl open <slug> --to <file> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--to <file>` | The new file. wl never writes over one that exists. | You want a copy that does not change with the plan |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/open@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Where files are](../files.md) · [The formats of the documents](../documents.md)

<!-- navigation: npm run docs writes it -->

---

[← wl log](log.md) · [All the pages](../../pages.md) · [wl cost →](cost.md)
