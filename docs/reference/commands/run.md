<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl run**

# wl run

Advance a run under the repository’s policy.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl run](#wl-run)
- [wl run --idea](#wl-run---idea)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl run

Take one piece of work as far as the policy allows, with nobody at the keyboard.

```text
wl run <slug> [--reply "<answer>"] [--client <id>] [--model <id>] [--guide <name>] [--json]
```

| Option | What it does |
| --- | --- |
| `--reply "<answer>"` | Your answer to the question that stopped it. It is a decision, so only you can give it. |
| `--client <id>` | The client for this time. Without it, the one of your settings. |
| `--model <id>` | The model for this time. Without it, the one of your settings. |
| `--guide <name>` | The guide that the model reads for this step. Without it, the one of its settings. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/run@1`.

```text
$ wl run clear-dates
clear-dates: none.
- plan: plan.checked (local-model with its default model, 40s, 1400 output tokens).
The checked spec needs the person’s approval.
To approve: ~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates/spec.md
Goal: Everybody reads the date of an invoice the same way.
Criteria:
1. The month has its name — checked by test "the month has its name"
Next: wl run clear-dates --reply "<answer>"
clear-dates, plan. Usually: not enough to compare yet (no plans with local-model and its default
model, and it takes 5)
```

## wl run --idea

Start from an idea that nobody planned yet.

```text
wl run --idea "<text>" --type <kind> [--client <id>] [--model <id>] [--guide <name>] [--json]
```

| Option | What it does |
| --- | --- |
| `--idea "<text>"` | What should change. |
| `--type <kind>` | The kind of change, such as fix or feat. The policy has to allow it. |
| `--client <id>` | The client for this time. Without it, the one of your settings. |
| `--model <id>` | The model for this time. Without it, the one of your settings. |
| `--guide <name>` | The guide that the model reads for this step. Without it, the one of its settings. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/run@1`.

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl policy](policy.md) · [All the pages](../../pages.md) · [wl factory →](factory.md)
