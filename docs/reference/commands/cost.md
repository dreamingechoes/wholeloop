<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl cost**

# wl cost

> **In short.** Says how much time and how many tokens a piece of work took, step by step, and how the last ones went.

<!-- generated: usage -->

```text
wl cost
wl cost --by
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

- You want to know which step is expensive.
- You are choosing a model for the plans or for the builds.
- You are about to give a policy, and want limits that fit.

For a review, the model line names the angles it read and the QA tasks it attempted.
The optional `readings` list in each model row comes from recorded turns. A QA run you started
on the same change counts too. When the controller takes over a reading, each turn counts once.

## In your client

```text
Run wl cost clear-dates. Which step took most of it, and why?
```

## In a terminal

**One change, step by step:**

```text
$ wl cost clear-dates
Cost of clear-dates, from the client's session files:

Step    Time  Messages  Tools  Output  Input  Cache write  Cache read
plan   7m 0s         0      0    1.4k   9.0k            0           0
Steps  7m 0s         0      0    1.4k   9.0k            0           0
Models: local-model with its default model (plan) 1.4k output tokens in 1 turn.
Time is the client's working time, excluding pauses between the person's messages.
```

**Which model does better with what:**

```text
$ wl cost --by difficulty
Headless builds by the difficulty of their task:
normal  local-model with its default model  1 build  1 passed at the first attempt  0 moved up  4.2k
                                            output tokens  40s
Too little evidence, with fewer than 5 builds: normal with local-model with its default model.
```

`wl` reads the usage that each client writes. When a client writes none, it says that it is unknown, and does not count
it as zero.

## Options

<!-- generated: options -->

### wl cost

Say what each step took in tokens and in time, from the records of the client.

```text
wl cost [<slug>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<slug>` | One piece of work, step by step. Without it, a line for each one. | You ask about one change |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/cost@1`.

### wl cost --by

Compare the models that did the same kind of work.

```text
wl cost --by <difficulty|angle> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--by <difficulty\|angle>` | difficulty: how builds went with each model. angle: what each reviewer found. | You choose models, or the questions of the reviews |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/cost-difficulty@1` or `wholeloop/cost-angles@1`.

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

**Related:** [Know what a step costs](../../guides/costs.md) · [Choose the models](../settings/models.md)

<!-- navigation: npm run docs writes it -->

---

[← wl open](open.md) · [All the pages](../../pages.md) · [wl discover →](discover.md)
