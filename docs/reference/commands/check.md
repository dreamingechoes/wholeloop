<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl check**

# wl check

Run the repository's own checks and summarise failures.

Run the checks of the repository, and show only what failed.

```text
wl check [--list] [--bail] [--timeout <seconds>] [--json] [--for <slug>]
```

| Option | What it does |
| --- | --- |
| `--list` | Say which checks there are and where they come from. It runs none. |
| `--bail` | Stop at the first check that fails. |
| `--timeout <seconds>` | The most that each check can take. Without it, the one of the repository, or 600. |
| `--json` | Print one object for a script. |
| `--for <slug>` | Check that build against its spec too, and record the result. It counts as an attempt. |

`--json` prints `wholeloop/check@2` or `wholeloop/check-list@1`.

```text
$ wl check
✓ test  0.3s
PASS (1 checks, 0.3s)
```

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | A check failed. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl build](build.md) · [All the pages](../../pages.md) · [wl confirm →](confirm.md)
