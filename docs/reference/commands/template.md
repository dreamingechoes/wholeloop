<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl template**

# wl template

> **In short.** Prints the shape of a document, such as a plan or a pull request: yours if you have one, or the built-in
> one.

<!-- generated: usage -->

```text
wl template <spec|prd|pull-request|issue|signal> [--default] [--json]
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

- You want your plans to have a section that your team always needs.
- You want to see what a document has, before you write it by hand.

## In your client

```text
Add a section about accessibility to the template of our plans.
```

## In a terminal

Copy the built-in one, change it, and name your file in the setting:

```text
$ wl template spec --default
# <A short title>

## Goal
<One or two sentences: what changes for the user or the code.>

## Context
<What exists today and why this is needed.>

## Acceptance criteria
- [ ] <Observable result> — checked by <a test name, a command, or the person>

## Success
- [ ] <How to tell after release that it worked> — checked by <a command, or the person>

…
```

```sh
wl config set spec-template docs/spec.md --shared
```

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `--default` | The built-in one, to copy it and write yours. | You want to start from ours, or compare |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/template@2` or `wholeloop/signal-template@1`.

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

**Related:** [Use your own templates](../../guides/rules-and-templates.md#use-your-own-templates) ·
[The formats of the documents](../documents.md)

<!-- navigation: npm run docs writes it -->

---

[← wl rules](rules.md) · [All the pages](../../pages.md) · [wl repo →](repo.md)
