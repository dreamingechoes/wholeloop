<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl run**

# wl run

> **In short.** Starts a model that takes one piece of work as far as you allowed, with nobody in front. When it needs
> you, it stops and says why.

<!-- generated: usage -->

```text
wl run
wl run --idea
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

| You want | Run |
| --- | --- |
| To go on with something that you started, while you do another thing | `wl run <name>` |
| To start with an idea and leave | `wl run --idea "<text>"` |
| To answer what it asked | `wl run <name> --reply "<answer>"` |

For many tasks, one after another, use the [factory](factory.md).

To choose more review for one idea, run `wl run --idea "Trim titles" --type fix --flow full`.
When a named initiative starts a new slice, you can also use `wl run <slug> --flow full`.
Only a person at the terminal can choose `--flow light` or `--flow full`. The choice gives
[defaults](../settings/reviews.md#choose-a-flow) for this change and grants no approvals.

Once the plan starts, omit the flag or repeat the recorded choice. A different choice stops the
command before it takes your answer. Resume older changes that have no recorded choice without
the flag. Use [wl flow](flow.md) with the name to see what the change uses.

## In your client

It is made for a terminal. From a client, the [skill of the step](../skills.md) does the same with you there. Nobody has
to choose one for ever: what one starts, the other goes on with.

## In a terminal

Here there is no permission to approve plans, so it writes the plan and stops:

```text
$ wl run clear-dates
clear-dates: none.
- plan: plan.checked (local-model with its default model in agent-docker, 40s, 1400 output tokens).
The checked spec needs the person’s approval.
To approve: ~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates/spec.md
Goal: Everybody reads the date of an invoice the same way.
Criteria:
1. The month has its name — checked by test "the month has its name"
Next: wl run clear-dates --reply "<answer>"
clear-dates, plan. Usually: not enough to compare yet (no plans with local-model and its default
model, and it takes 5)
```

As the change runs, the error stream names each phase when it starts and gives its result
when it ends. Parallel readers share one round. After a correction, look for **Recorded work**
in the report or run [`wl flow <slug>`](flow.md) again. The output tokens on each row count
all its turns. An allowance alone cannot tell you what a client spent. The JSON report keeps
each turn and adds `history` when the run recorded work.

*Next* has the command to answer. With a [policy](policy.md), it goes on by itself up to where you said.

## Options

<!-- generated: options -->

### wl run

Take one piece of work as far as the policy allows, with nobody at the keyboard.

```text
wl run <slug> [--flow light|full] [--reply "<answer>"] [--client <id>] [--model <id>]
       [--guide <name>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--flow light\|full` | Choose light or full for this change only, before its plan starts. | This change needs different defaults |
| `--reply "<answer>"` | Your answer to the question that stopped it. It is a decision, so only you can give it. | It stopped with a question |
| `--client <id>` | The client for this time. Without it, the one of your settings. | Another client does this kind of work better |
| `--model <id>` | The model for this time. Without it, the one of your settings. | This piece of work needs a better model, or a cheaper one |
| `--guide <name>` | The guide that the model reads for this step. Without it, the one of its settings. | This change needs more care, or less |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/run@1`.

### wl run --idea

Start from an idea that nobody planned yet.

```text
wl run --idea "<text>" --type <kind> [--flow light|full] [--client <id>] [--model <id>]
       [--guide <name>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--idea "<text>"` | What should change. | There is no plan yet |
| `--type <kind>` | The kind of change, such as fix or feat. The policy has to allow it. | It is not a feature |
| `--flow light\|full` | Choose light or full for this change only, before its plan starts. | This change needs different defaults |
| `--client <id>` | The client for this time. Without it, the one of your settings. | Another client does this kind of work better |
| `--model <id>` | The model for this time. Without it, the one of your settings. | This piece of work needs a better model, or a cheaper one |
| `--guide <name>` | The guide that the model reads for this step. Without it, the one of its settings. | This change needs more care, or less |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/run@1`.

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

**Related:** [Run without anybody there](../../guides/run-alone.md) · [Answer a run](../../guides/answer.md) ·
[What a turn may do](../turns.md)

<!-- navigation: npm run docs writes it -->

---

[← wl policy](policy.md) · [All the pages](../../pages.md) · [wl factory →](factory.md)
