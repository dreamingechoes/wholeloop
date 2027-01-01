<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl drop**

# wl drop

> **In short.** Leaves a piece of work that was not merged, and keeps why.

<!-- generated: usage -->

```text
wl drop <slug> "<reason>" [--json]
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

- You changed your mind, or something else solved it.
- A build went wrong and you prefer to start again from another plan.

## In your client

```text
Drop other-languages: the new calendar solves it.
```

## In a terminal

```text
$ wl drop other-languages "The new calendar solves it"
Dropped other-languages. Reason: The new calendar solves it
```

It removes nothing that has work inside. The answer has the commands that clean the folder and the branch, when there
are any.

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `<reason>` | Why you leave it. wl log keeps it. | Always: it is the first thing that somebody asks later |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/drop@1`.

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

**Related:** [`wl done`](done.md) · [`wl clean`](clean.md)

<!-- navigation: npm run docs writes it -->

---

[← wl done](done.md) · [All the pages](../../pages.md) · [wl goal →](goal.md)
