<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl clean**

# wl clean

Remove the worktree and branch of a finished build, or old folders.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl clean](#wl-clean)
- [wl clean --old-folders](#wl-clean---old-folders)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl clean

Remove the worktree and the branch of a build that merged or was dropped.

```text
wl clean <slug> [--discard] [--json]
```

| Option | What it does |
| --- | --- |
| `--discard` | Remove them although they have changes or commits that nobody merged. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/clean@1`.

```text
$ wl clean clear-dates
Removed worktree ~/.wholeloop/projects/dates-5b0e7c91d2/worktrees/clear-dates.
Deleted local branch feat/clear-dates.
```

## wl clean --old-folders

List the working folders that an earlier place of the files left behind.

```text
wl clean [--old-folders] [--json]
```

| Option | What it does |
| --- | --- |
| `--old-folders` | Remove those folders. Without it, wl only lists them. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/clean-folders@1`.

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl lessons](lessons.md) · [All the pages](../../pages.md) · [wl policy →](policy.md)
