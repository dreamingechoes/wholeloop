<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl cost**

# wl cost

Report what each step of a run cost, from the client session files.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl cost](#wl-cost)
- [wl cost --by](#wl-cost---by)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl cost

Say what each step took in tokens and in time, from the records of the client.

```text
wl cost [<slug>] [--json]
```

| Option | What it does |
| --- | --- |
| `<slug>` | One piece of work, step by step. Without it, a line for each one. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/cost@1`.

```text
$ wl cost clear-dates
Cost of clear-dates, from the client's session files:

Step    Time  Messages  Tools  Output  Input  Cache write  Cache read
plan   7m 0s         0      0    1.4k   9.0k            0           0
Steps  7m 0s         0      0    1.4k   9.0k            0           0
Models: local-model with its default model (plan) 1.4k output tokens in 1 turn.
Time is the client's working time, excluding pauses between the person's messages.
```

## wl cost --by

Compare the models that did the same kind of work.

```text
wl cost --by <difficulty|angle> [--json]
```

| Option | What it does |
| --- | --- |
| `--by <difficulty\|angle>` | difficulty: how builds went with each model. angle: what each reviewer found. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/cost-difficulty@1` or `wholeloop/cost-angles@1`.

```text
$ wl cost --by difficulty
Headless builds by the difficulty of their task:
normal  local-model with its default model  1 build  1 passed at the first attempt  0 moved up  4.2k
                                            output tokens  40s
Too little evidence, with fewer than 5 builds: normal with local-model with its default model.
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

[← wl open](open.md) · [All the pages](../../pages.md) · [wl discover →](discover.md)
