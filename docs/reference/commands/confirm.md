<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl confirm**

# wl confirm

Record a check the person made.

Record what you saw when you checked a criterion that only a person can check.

```text
wl confirm <slug> "<criterion>" --note "<what the person saw>" [--not | --not-met] [--json]
```

| Option | What it does |
| --- | --- |
| `<criterion>` | The text of the criterion, as the spec or the rollout has it. |
| `--note "<what the person saw>"` | What you saw. |
| `--not` | The condition to go back did not happen. Only for a rollback rule of a rollout. |
| `--not-met` | It is not as the criterion says. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/confirm@1`.

```text
$ wl confirm clear-dates "An invoice is easy to read" --note "I read three"
Checked by the person: An invoice is easy to read — checked by the person (met). I read three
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

[← wl check](check.md) · [All the pages](../../pages.md) · [wl review →](review.md)
