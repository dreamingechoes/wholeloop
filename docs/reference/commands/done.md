<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl done**

# wl done

End work with its decision or its approved spec.

End work that goes on somewhere else: a decision to go ahead, an approved spec or a goal.

```text
wl done <slug> [--note "<why>"] [--json]
```

| Option | What it does |
| --- | --- |
| `--note "<why>"` | Who goes on with it, or why it ends here. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/done@1`.

```text
$ wl done unreadable-dates --note "The team of invoices plans it"
Done: unreadable-dates ends with its decision to go ahead.
Next: nothing. /wl-plan --from unreadable-dates <idea> opens it again.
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

[← wl pr](pr.md) · [All the pages](../../pages.md) · [wl drop →](drop.md)
