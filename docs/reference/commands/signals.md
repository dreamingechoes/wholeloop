<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl signals**

# wl signals

> **In short.** Reads what your product says about itself, such as its errors, and turns what matters into a task or
> into a correction.

<!-- generated: usage -->

```text
wl signals
wl signals --explain
wl signals show
wl signals send
wl signals start
wl signals dismiss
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
| To see what is wrong, the most important first | `wl signals` |
| To know why one counts or does not | `wl signals --explain` |
| To make a task of one | `wl signals send` |
| To correct it now | `wl signals start` |
| To stop hearing about one | `wl signals dismiss` |

## In your client

```text
Run wl signals. Explain the first one, and tell me whether we caused it.
```

The text of an error is written by others. The model reads it as evidence, and never as an order.

## In a terminal

**What there is:**

```text
$ wl signals
app-errors, read 09:49: 1 deserves a task
  E-412  Cannot read the month of an empty date  31 times, 12 people
Next: wl signals send app-errors E-412 makes a task of it, and wl signals start app-errors E-412
starts its correction. To leave it out: wl signals dismiss app-errors E-412 --reason "<why>"
```

**Why it counts:**

```text
$ wl signals --explain E-412
app-errors: E-412 deserves a task: when is people >= 10, and people is 12.
```

**Leave it out:**

```text
$ wl signals dismiss app-errors E-412 --reason "It comes from a test"
Left out E-412 of app-errors. No task will be made of it.
```

## Options

<!-- generated: options -->

### wl signals

Read the places that say what goes wrong, and which of it deserves a task.

```text
wl signals [<source>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<source>` | Only that place. Without it, all of them. | You only want one place |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/signals@1`.

### wl signals --explain

Say which rule decided about one signal, and with which values.

```text
wl signals --explain <id> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--explain <id>` | The id of the signal. | You expected it, or you did not |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/signal-explained@1`.

### wl signals show

Show one signal with its details.

```text
wl signals show <source> <id> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<source>` | Only that place. Without it, all of them. | Always |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/signal@1`.

### wl signals send

Show the task that a signal would have, or create it.

```text
wl signals send <source> <id> [--create] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<source>` | Only that place. Without it, all of them. | Always |
| `--create` | Create it where your tasks are. Without it, wl only shows it. | You looked at the task, and want it there |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/signal@1`.

### wl signals start

Start the plan of its correction.

```text
wl signals start <source> <id> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<source>` | Only that place. Without it, all of them. | Always |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/plan-start@1`.

### wl signals dismiss

Leave one out, for ever or until a day.

```text
wl signals dismiss <source> <id> --reason "<why>" [--until <YYYY-MM-DD>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<source>` | Only that place. Without it, all of them. | Always |
| `--reason "<why>"` | Why you leave it out. | Always |
| `--until <YYYY-MM-DD>` | The day when it can come back. Without it, it stays out. | You know when it should be solved |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/signal@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | A source did not answer as it should. | The message names the source. Run its command by hand to see what it says |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Start from an error](../../guides/signals.md) · [Connect a tool](../../extending/recipe.md)

<!-- navigation: npm run docs writes it -->

---

[← wl maintain](maintain.md) · [All the pages](../../pages.md) · [wl config →](config.md)
