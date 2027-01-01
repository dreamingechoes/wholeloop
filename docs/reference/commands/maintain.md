<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl maintain**

# wl maintain

> **In short.** Looks for the routine work that a project needs, such as old dependencies, and starts a plan for what
> you choose.

<!-- generated: usage -->

```text
wl maintain
wl maintain show
wl maintain start
wl maintain dismiss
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
| To see what needs care | `wl maintain` |
| To read one of them | `wl maintain show` |
| To do it | `wl maintain start` |
| To stop hearing about one | `wl maintain dismiss` |

## In your client

```text
Run wl maintain. Which of these can break something, and which is safe?
```

## In a terminal

**What there is:**

```text
$ wl maintain
dependencies: 1 open
  left-pad  Update left-pad to 1.3.0

Next: wl maintain show dependencies left-pad, or start or dismiss it.
```

**One of them:**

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

**Leave it out**, with a reason:

```text
$ wl maintain dismiss dependencies left-pad --reason "We remove it this month"
Dismissed left-pad. The routine dependencies will not propose it again.
```

## Options

<!-- generated: options -->

### wl maintain

Run the routines that you connected, and list what they propose.

```text
wl maintain [<routine>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<routine>` | Only that routine. Without it, all of them. | You only want one kind of work |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/maintenance@1`.

### wl maintain show

Show one proposal with its details.

```text
wl maintain show <routine> <id> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<routine>` | Only that routine. Without it, all of them. | Always: it says where the item comes from |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/maintenance-item@1`.

### wl maintain start

Start the plan of one proposal.

```text
wl maintain start <routine> <id> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<routine>` | Only that routine. Without it, all of them. | Always |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/plan-start@1`.

### wl maintain dismiss

Leave one out, so that nobody starts it.

```text
wl maintain dismiss <routine> <id> --reason "<why>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<routine>` | Only that routine. Without it, all of them. | Always |
| `--reason "<why>"` | Why you leave it out. | Always: it is asked again when the item changes |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/maintenance-item@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | A routine did not answer as it should. | The message names the routine. Run its command by hand to see what it says |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Keep a project up to date](../../guides/maintenance.md) ·
[Settings of the factory](../settings/factory.md)

<!-- navigation: npm run docs writes it -->

---

[← wl answer](answer.md) · [All the pages](../../pages.md) · [wl signals →](signals.md)
