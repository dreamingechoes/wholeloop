<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl next**

# wl next

> **In short.** Says the most urgent thing to do in this repository, with the command for it. It is the answer to *where
> was I?*

<!-- generated: usage -->

```text
wl next [--json]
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

- At the start of the day, or after some days away.
- You closed the client in the middle of something.
- You have finished one thing and want the next one.

## In your client

```text
Run wl next, and go on with what it says.
```

The skills run it by themselves when a step ends, so usually you only read what comes next.

## In a terminal

```text
$ wl next
clear-dates is approved and ready to build.
  /wl-build clear-dates
Follow it now.
```

*Follow it now* is for the model of a client: it can go on without asking you, because the next step will ask when it
needs you.

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/next@1`.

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

**Related:** [`wl status`](status.md), for all the work · [Follow the work](../../guides/follow-the-work.md)

<!-- navigation: npm run docs writes it -->

---

[← wl uninstall](uninstall.md) · [All the pages](../../pages.md) · [wl status →](status.md)
