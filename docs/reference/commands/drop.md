<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl drop**

# wl drop

Drop work before its merge and show what it left.

Leave work before its merge. It says which branch and which files stay.

```text
wl drop <slug> "<reason>" [--json]
```

| Option | What it does |
| --- | --- |
| `<reason>` | Why you leave it. wl log keeps it. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/drop@1`.

```text
$ wl drop other-languages "The new calendar solves it"
Dropped other-languages. Reason: The new calendar solves it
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

[← wl done](done.md) · [All the pages](../../pages.md) · [wl goal →](goal.md)
