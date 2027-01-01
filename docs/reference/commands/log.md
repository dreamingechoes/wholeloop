<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl log**

# wl log

> **In short.** Tells what happened, in order: who decided what, when, and with which result.

<!-- generated: usage -->

```text
wl log [<slug>] [--since <date>] [--json]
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

- You want to know why something is as it is, weeks later.
- Something went on while you were away, and you want to read it from your last look.

## In your client

```text
Run wl log clear-dates and explain why we chose the long name of the month.
```

## In a terminal

**The whole life of one change:**

```text
$ wl log clear-dates
clear-dates

2026-12-07
  10:03  Plan started: Show dates as day, month and year
  10:03  Guide of the plan: standard
  10:17  Spec approved by the person
  10:31  Build started on feat/clear-dates
  10:31  Guide of the build: standard
  10:45  Check 1 passed
  10:52  Checked by the person, met: An invoice is easy to read — checked by the person
           I read three
  11:06  Committed 9f2c41b
  11:27  Pull request opened: https://github.com/example/dates/pull/1 · Seen on the code host
  11:34  Pull request: no checks
  11:41  Merged as 9f2c41b
  11:48  flag.new-dates read at 0%
```

**What happened since you last looked**, in this repository:

```sh
wl log
```

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `<slug>` | Only this piece of work, from its start. | You ask about one change |
| `--since <date>` | From this day, as in 2027-01-31. Without it, from your last look. | You were away, and want to choose the day |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/log@1`.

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

**Related:** [`wl status`](status.md), for how it is now · [Follow the work](../../guides/follow-the-work.md)

<!-- navigation: npm run docs writes it -->

---

[← wl view](view.md) · [All the pages](../../pages.md) · [wl open →](open.md)
