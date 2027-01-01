<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl rules**

# wl rules

> **In short.** Lists the rules that your repository already has, and which ones each step reads: `AGENTS.md`, the
> contribution guide, its skills.

<!-- generated: usage -->

```text
wl rules [--step plan|build|commit|pr|release|review] [--for <slug>] [--json]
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

- The model did not follow a rule, and you want to know whether it saw it.
- You are writing a rule, and want to know where to put it.

## In your client

```text
Run wl rules --step review. Which of our rules does a reviewer read?
```

## In a terminal

```text
$ wl rules
guidance: AGENTS.md
guidance: .wholeloop/config.json · settings
```

`wl` copies none of them. It says to the model where they are, and the model reads them there.

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `--step plan\|build\|commit\|pr\|release\|review` | Only what that step needs. | You ask about one step |
| `--for <slug>` | Only what applies to the paths of that piece of work. | Your rules are different in each folder |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/rules@1`.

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

**Related:** [Rules and templates](../../guides/rules-and-templates.md) ·
[Conventions that it knows](../../extending/convention.md)

<!-- navigation: npm run docs writes it -->

---

[← wl guides](guides.md) · [All the pages](../../pages.md) · [wl template →](template.md)
