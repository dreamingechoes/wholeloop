<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl guides**

# wl guides

> **In short.** Lists the guides that a model reads before each step, or prints one. A guide is how to do the step well.

<!-- generated: usage -->

```text
wl guides [<name> <step>] [--json]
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

- You want to know what the model is told before it plans or builds.
- You want to write your own, and start from one that works.

## In your client

You choose a guide by its name when you ask for a step:

```text
/wl-build clear-dates, with the thorough guide
```

## In a terminal

```text
$ wl guides
standard  plan, build, frame, discover, reserve, qa  comes with wl

every model  reads standard  the default

Write one in .wholeloop/guides/<name>/, and choose it with wl config set guides "*=<name>".
.wholeloop/config.json shares it.
```

**Read one:**

```sh
wl guides standard build
```

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `<name>` | The guide to print, and its step, as in standard build. | You want to read it, or copy it |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/guides@1`.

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

**Related:** [Write a guide](../../extending/guide.md) · [All the settings](../settings.md)

<!-- navigation: npm run docs writes it -->

---

[← wl flow](flow.md) · [All the pages](../../pages.md) · [wl rules →](rules.md)
