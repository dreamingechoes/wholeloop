<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl status**

# wl status

> **In short.** Lists the work of this repository and where each piece is, or tells everything about one.

<!-- generated: usage -->

```text
wl status
wl status <slug>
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
| To see what is open here | `wl status` |
| The same, for all your repositories | `wl status --all` |
| To know why one piece of work is where it is | `wl status <name>` |

## In your client

```text
Run wl status and tell me what waits for me, and since when.
```

To see it with your eyes instead of reading it, open [the page](view.md).

## In a terminal

**Everything that is open:**

```text
$ wl status
clear-dates       committed  commit 9f2c41b, ready for a pull request: wl pr clear-dates; 1 checked
                             by the person (for 14m)
unreadable-dates  done       ended with its decision to go ahead: The team of invoices plans it (for
                             1h 38m)
date-formats      answered   1 finding, 1 unknown, budget 30.0k, spend not readable (for 1h 59m)
```

Each line has the name, the state and what comes next.

**One piece of work:**

```text
$ wl status clear-dates
clear-dates  committed  commit 9f2c41b, ready for a pull request: wl pr clear-dates; 1 checked by
                        the person (for 7m)
Checked by the person: An invoice is easy to read — checked by the person (met). I read three
```

**A run that stopped.** It says what it asks, and how to answer:

```text
$ wl status invoices-show-month-as-number
Waiting for your answer or decision
  invoices-show-month-as-number  planning  Should the month have its whole name? Next:
                                           wl answer invoices-show-month-as-number "<answer>" (for
                                           7m, 40s and 640 output tokens in 1 turn)
Item 31 went before the rest for this: place 1 in the queue.
```

## Options

<!-- generated: options -->

### wl status

List the open work of this repository, what needs you first.

```text
wl status [--all] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--all` | The work of every repository, and not only of this one. | You work in several projects at the same time |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/status@2`.

### wl status <slug>

Show one piece of work: its attempts, its checks, its reviews and what is next.

```text
wl status <slug> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/status@2`.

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

**Related:** [`wl next`](next.md) · [`wl log`](log.md), for what happened · [`wl view`](view.md)

<!-- navigation: npm run docs writes it -->

---

[← wl next](next.md) · [All the pages](../../pages.md) · [wl view →](view.md)
