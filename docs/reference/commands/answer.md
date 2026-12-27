<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl answer**

# wl answer

> **In short.** Answers a question that stopped a run, so that it can go on. The answer is a decision, and only you can
> give it.

<!-- generated: usage -->

```text
wl answer <slug> "<answer>" [--json]
```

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

- `wl next`, the page or a message says that a run waits for your answer.

## In your client

In a conversation, say your answer and the model records it. From anywhere else, use the command. It does not need the
conversation where the question came up.

```text
What does invoices-show-month-as-number ask? I want to answer it.
```

## In a terminal

See the question first with `wl status <name>`. Then:

```text
$ wl answer invoices-show-month-as-number "Yes, with its whole name"
Recorded your answer to: Should the month have its whole name?
No watch is running. Start one with wl factory --watch to resume it.
```

If the factory is looking for work, it goes on by itself. If not, start it or use `wl run <name>`.

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `<answer>` | Your answer. It is a decision, so only you can give it. | Always. Say also why, if it will matter to whoever reads the change |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/answer@1`.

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

**Related:** [Answer a run](../../guides/answer.md) · [When nobody will answer](../../guides/questions.md)

<!-- navigation: npm run docs writes it -->

---

[← wl factory](factory.md) · [All the pages](../../pages.md) · [wl maintain →](maintain.md)
