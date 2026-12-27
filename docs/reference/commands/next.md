<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl next**

# wl next

Say what to do next in this repository, and the command for it.

Say the most urgent thing to do in this repository, with the command for it.

```text
wl next [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/next@1`.

```text
$ wl next
clear-dates is approved and ready to build.
  /wl-build clear-dates
Follow it now.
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

[← wl uninstall](uninstall.md) · [All the pages](../../pages.md) · [wl status →](status.md)
