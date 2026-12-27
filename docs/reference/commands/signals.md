<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl signals**

# wl signals

See what goes wrong in your product, and make tasks of it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl signals](#wl-signals)
- [wl signals --explain](#wl-signals---explain)
- [wl signals show](#wl-signals-show)
- [wl signals send](#wl-signals-send)
- [wl signals start](#wl-signals-start)
- [wl signals dismiss](#wl-signals-dismiss)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl signals

Read the places that say what goes wrong, and which of it deserves a task.

```text
wl signals [<source>] [--json]
```

| Option | What it does |
| --- | --- |
| `<source>` | Only that place. Without it, all of them. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/signals@1`.

```text
$ wl signals
app-errors, read 09:49: 1 deserves a task
  E-412  Cannot read the month of an empty date  31 times, 12 people
Next: wl signals send app-errors E-412 makes a task of it, and wl signals start app-errors E-412
starts its correction. To leave it out: wl signals dismiss app-errors E-412 --reason "<why>"
```

## wl signals --explain

Say which rule decided about one signal, and with which values.

```text
wl signals --explain <id> [--json]
```

| Option | What it does |
| --- | --- |
| `--explain <id>` | The id of the signal. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/signal-explained@1`.

```text
$ wl signals --explain E-412
app-errors: E-412 deserves a task: when is people >= 10, and people is 12.
```

## wl signals show

Show one signal with its details.

```text
wl signals show <source> <id> [--json]
```

| Option | What it does |
| --- | --- |
| `<source>` | Only that place. Without it, all of them. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/signal@1`.

## wl signals send

Show the task that a signal would have, or create it.

```text
wl signals send <source> <id> [--create] [--json]
```

| Option | What it does |
| --- | --- |
| `<source>` | Only that place. Without it, all of them. |
| `--create` | Create it where your tasks are. Without it, wl only shows it. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/signal@1`.

## wl signals start

Start the plan of its correction.

```text
wl signals start <source> <id> [--json]
```

| Option | What it does |
| --- | --- |
| `<source>` | Only that place. Without it, all of them. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/plan-start@1`.

## wl signals dismiss

Leave one out, for ever or until a day.

```text
wl signals dismiss <source> <id> --reason "<why>" [--until <YYYY-MM-DD>] [--json]
```

| Option | What it does |
| --- | --- |
| `<source>` | Only that place. Without it, all of them. |
| `--reason "<why>"` | Why you leave it out. |
| `--until <YYYY-MM-DD>` | The day when it can come back. Without it, it stays out. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/signal@1`.

```text
$ wl signals dismiss app-errors E-412 --reason "It comes from a test"
Left out E-412 of app-errors. No task will be made of it.
```

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | A source did not answer as it should. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl maintain](maintain.md) · [All the pages](../../pages.md) · [wl config →](config.md)
