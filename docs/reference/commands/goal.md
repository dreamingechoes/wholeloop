<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl goal**

# wl goal

Agree a result with its number, and see how far it is.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl goal start](#wl-goal-start)
- [wl goal check](#wl-goal-check)
- [wl goal approve](#wl-goal-approve)
- [wl goal](#wl-goal)
- [wl goal --continue](#wl-goal---continue)
- [wl goal --allow](#wl-goal---allow)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl goal start

Open the document of a goal: a result, the number that shows it and its limits.

```text
wl goal start <slug> "<what should be true>" [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/goal-start@1`.

```text
$ wl goal start faster-search "A search answers in less than 200 ms"
Goal: ~/.wholeloop/projects/dates-5b0e7c91d2/work/faster-search/goal.md
Sections: Goal, Measure, Guardrails, Limits
Next: write its measure and limits with the person, then run wl goal check faster-search
```

## wl goal check

Say what the document still needs, and read its number once.

```text
wl goal check <slug> [--metric <name> --value "<number>"] [--json]
```

| Option | What it does |
| --- | --- |
| `--metric <name>` | A number of the goal that only a person can read. |
| `--value "<number>"` | What it is now, with its unit. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/goal-check@1`.

```text
$ wl goal check faster-search
search-time: 340 now, read 3 times between 340 and 340. The goal is at most 200.
search-errors: 0 now, and it has to stay at most 0.
A gain of less than 10 does not count. At most 5 attempts, until 2027-01-31.
Next: show it to the person. When they agree, run wl goal approve faster-search
```

## wl goal approve

Agree the goal. From then on its number is read by wl alone.

```text
wl goal approve <slug> [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/goal-approve@1`.

```text
$ wl goal approve faster-search
Agreed: faster-search, from 340 to at most 200, in at most 5 attempts until 2027-01-31.
Next: /wl-goal faster-search plans the first attempt. wl goal faster-search says how far it is.
```

## wl goal

Say how far each goal is, or tell one with its attempts.

```text
wl goal [<slug>] [--json]
```

| Option | What it does |
| --- | --- |
| `<slug>` | One goal. Without it, all the open ones. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/goals@1` or `wholeloop/goal@1`.

```text
$ wl goal
faster-search  search-time: 340. The goal is at most 200. 0 of 5 attempts, until 2027-01-31.
```

## wl goal --continue

Try again after a goal stopped for lack of gains.

```text
wl goal <slug> --continue "<idea>" [--json]
```

| Option | What it does |
| --- | --- |
| `--continue "<idea>"` | What to try next. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/plan-start@1`.

## wl goal --allow

Let an attempt go on although it changed a file that measures the goal.

```text
wl goal <slug> --allow <attempt> [--json]
```

| Option | What it does |
| --- | --- |
| `--allow <attempt>` | The attempt that you looked at. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/goal-allow@1`.

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | The number could not be read, so nobody can agree the goal yet. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl drop](drop.md) · [All the pages](../../pages.md) · [wl release →](release.md)
