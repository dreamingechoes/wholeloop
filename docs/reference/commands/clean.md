<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl clean**

# wl clean

> **In short.** Removes the folder and the branch of a change that is already merged or dropped. It keeps the record.

<!-- generated: usage -->

```text
wl clean
wl clean --old-folders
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

- After a merge, when you no longer need to look at the build.
- Its folder has thousands of files, such as the ones of the dependencies, and you want the room.

## In your client

```text
Clean clear-dates. It is merged.
```

## In a terminal

```text
$ wl clean clear-dates
Removed worktree ~/.wholeloop/projects/dates-5b0e7c91d2/worktrees/clear-dates.
Deleted local branch feat/clear-dates.
```

It refuses while there is something that nobody merged, and says what. The branch on your code host stays, and
`wl release` prints the command that removes it.

**The folders of an earlier place.** A repository that kept your work in its own `.wholeloop/`, and
[no longer does](../files.md), still has the old folders. First it lists them, and removes nothing. Then you remove
them:

```sh
wl clean
wl clean --old-folders
```

## Options

<!-- generated: options -->

### wl clean

Remove the worktree and the branch of a build that merged or was dropped.

```text
wl clean <slug> [--discard] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--discard` | Remove them although they have changes or commits that nobody merged. | You saw what would be lost, and you do not want it |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/clean@1`.

### wl clean --old-folders

List the working folders that an earlier place of the files left behind.

```text
wl clean [--old-folders] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--old-folders` | Remove those folders. Without it, wl only lists them. | You read the list, and nothing there is yours |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/clean-folders@1`.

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

**Related:** [Where files are](../files.md) · [`wl drop`](drop.md)

<!-- navigation: npm run docs writes it -->

---

[← wl lessons](lessons.md) · [All the pages](../../pages.md) · [wl policy →](policy.md)
