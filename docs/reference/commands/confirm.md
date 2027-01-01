<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl confirm**

# wl confirm

> **In short.** Records what a person saw, for a criterion that no program can judge.

<!-- generated: usage -->

```text
wl confirm <slug> "<criterion>" --note "<what the person saw>" [--not | --not-met] [--json]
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

- A plan has a criterion *checked by the person*, and you looked at it.
- A step of a rollout asks for something that only you can see.

## In your client

Say what you saw. The model records it with your words:

```text
I opened three invoices, and their dates are easy to read.
```

## In a terminal

```text
$ wl confirm clear-dates "An invoice is easy to read" --note "I read three"
Checked by the person: An invoice is easy to read — checked by the person (met). I read three
```

Write the criterion as the plan has it. `wl build finish` and `wl learn` list the ones that wait for you.

**It is not as it should be:**

```sh
wl confirm clear-dates "An invoice is easy to read" --not-met --note "The year is cut on a phone"
```

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `<criterion>` | The text of the criterion, as the spec or the rollout has it. | Always: it says which one |
| `--note "<what the person saw>"` | What you saw. | Always. *It is fine* helps nobody later |
| `--not` | The condition to go back did not happen. Only for a rollback rule of a rollout. | A rollout asks whether the reason to go back happened, and it did not |
| `--not-met` | It is not as the criterion says. | You looked, and it is not right |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/confirm@1`.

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

**Related:** [Build a change](../../steps/build.md) · [Learn from a change](../../steps/learn.md) ·
[How a criterion is proven](../evidence.md)

<!-- navigation: npm run docs writes it -->

---

[← wl check](check.md) · [All the pages](../../pages.md) · [wl qa →](qa.md)
