<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl maintain**

# wl maintain

See the maintenance that routines propose, and start or dismiss it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl maintain](#wl-maintain)
- [wl maintain show](#wl-maintain-show)
- [wl maintain start](#wl-maintain-start)
- [wl maintain dismiss](#wl-maintain-dismiss)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl maintain

Run the routines that you connected, and list what they propose.

```text
wl maintain [<routine>] [--json]
```

| Option | What it does |
| --- | --- |
| `<routine>` | Only that routine. Without it, all of them. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/maintenance@1`.

```text
$ wl maintain
dependencies: 1 open
  left-pad  Update left-pad to 1.3.0

Next: wl maintain show dependencies left-pad, or start or dismiss it.
```

## wl maintain show

Show one proposal with its details.

```text
wl maintain show <routine> <id> [--json]
```

| Option | What it does |
| --- | --- |
| `<routine>` | Only that routine. Without it, all of them. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/maintenance-item@1`.

```text
$ wl maintain show dependencies left-pad
# Update left-pad to 1.3.0

Type: chore

left-pad 1.1.0 is behind.

## Acceptance criteria
- [ ] The tests pass — checked by test "the year is written"

Next: wl maintain start dependencies left-pad, or wl maintain dismiss dependencies left-pad --reason
"<why>"
```

## wl maintain start

Start the plan of one proposal.

```text
wl maintain start <routine> <id> [--json]
```

| Option | What it does |
| --- | --- |
| `<routine>` | Only that routine. Without it, all of them. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/plan-start@1`.

## wl maintain dismiss

Leave one out, so that nobody starts it.

```text
wl maintain dismiss <routine> <id> --reason "<why>" [--json]
```

| Option | What it does |
| --- | --- |
| `<routine>` | Only that routine. Without it, all of them. |
| `--reason "<why>"` | Why you leave it out. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/maintenance-item@1`.

```text
$ wl maintain dismiss dependencies left-pad --reason "We remove it this month"
Dismissed left-pad. The routine dependencies will not propose it again.
```

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | A routine did not answer as it should. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl answer](answer.md) · [All the pages](../../pages.md) · [wl signals →](signals.md)
