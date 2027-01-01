<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl repo**

# wl repo

> **In short.** Tells `wl` that a repository is in another folder, so that its history, its settings and its builds are
> found again.

<!-- generated: usage -->

```text
wl repo moved <old-path> [--json]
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

- You moved the folder of a project, or gave it another name.

## In your client

```text
I moved this repository from ~/old/dates. Tell wl.
```

## In a terminal

Run it from the new place, with the old one:

```text
$ wl repo moved ~/old/dates
Linked 1 recorded piece of work and the settings of ~/old/dates to ~/code/dates.
```

A second clone is not a repository that moved. Each clone has its own work, and nothing has to be said.

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `<old-path>` | The folder where it was. | Always |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/repo-moved@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | A worktree could not be linked again. | The message names the folder of that build. Its work is there, and `git worktree repair` can link it |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Where files are](../files.md) · [`wl doctor`](doctor.md)

<!-- navigation: npm run docs writes it -->

---

[← wl template](template.md) · [All the pages](../../pages.md) · [Skills →](../skills.md)
