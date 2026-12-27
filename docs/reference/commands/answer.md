# wl answer

Answer a parked run, for the factory watch to resume it.

Answer what a stopped piece of work asked. The factory goes on with it at its next look.

```text
wl answer <slug> "<answer>" [--json]
```

| Option | What it does |
| --- | --- |
| `<answer>` | Your answer. Only from your own terminal, because it is a decision. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/answer@1`.

```text
$ wl answer invoices-show-month-as-number "Yes, with its whole name"
Recorded your answer to: Should the month have its whole name?
No watch is running. Start one with wl factory --watch to resume it.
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

[← wl factory](factory.md) · [All the pages](../../README.md) · [wl maintain →](maintain.md)
