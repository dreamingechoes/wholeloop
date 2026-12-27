<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl repo**

# wl repo

Link the recorded work of a repository again after moving it.

Find the recorded work again after the folder of the repository moved.

```text
wl repo moved <old-path> [--json]
```

| Option | What it does |
| --- | --- |
| `<old-path>` | The folder where it was. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/repo-moved@1`.

```text
$ wl repo moved ~/old/dates
Linked 1 recorded piece of work and the settings of ~/old/dates to ~/code/dates.
```

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | A worktree could not be linked again. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl template](template.md) · [All the pages](../../pages.md) · [Skills →](../skills.md)
