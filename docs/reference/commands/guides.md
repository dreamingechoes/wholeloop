<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl guides**

# wl guides

Show the guides of each step and which model reads each one.

Say which guide each model reads at each step, or print one.

```text
wl guides [<name> <step>] [--json]
```

| Option | What it does |
| --- | --- |
| `<name>` | The guide to print, and its step, as in standard build. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/guides@1`.

```text
$ wl guides
standard  plan, build, frame, discover, reserve  comes with wl

every model  reads standard  the default

Write one in .wholeloop/guides/<name>/, and choose it with wl config set guides "*=<name>".
.wholeloop/config.json shares it.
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

[← wl config](config.md) · [All the pages](../../pages.md) · [wl rules →](rules.md)
