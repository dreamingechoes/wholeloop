<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl template**

# wl template

Show the template that a spec, PRD, issue or pull request follows.

Print the template of a document, and which file it comes from.

```text
wl template <spec|prd|pull-request|issue|signal> [--default] [--json]
```

| Option | What it does |
| --- | --- |
| `--default` | The built-in one, to copy it and write yours. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/template@2` or `wholeloop/signal-template@1`.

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

## Out of scope
- <What this change deliberately does not do.>

## Checks
<The commands that prove it, normally those wl check runs, plus any new test to add.>

## Open questions
```

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl rules](rules.md) · [All the pages](../../pages.md) · [wl repo →](repo.md)
