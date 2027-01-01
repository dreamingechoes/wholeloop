<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl goal**

# wl goal

> **In short.** Agrees a number that several changes will move, reads it after each one, and says how far it is.

<!-- generated: usage -->

```text
wl goal start
wl goal check
wl goal approve
wl goal
wl goal --continue
wl goal --allow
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
| To agree what to reach, and when to stop | `/wl-goal`, in your client |
| To see how far you are | `wl goal` |
| To start the next attempt | `wl goal <name> --continue "<idea>"` |

## In your client

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-goal <what you want to reach>` | `$wl-goal <what you want to reach>` | `@wl-goal <what you want to reach>` |

With the name of a goal, the skill says where it is and proposes what to try next.

## In a terminal

**Open it:**

```text
$ wl goal start faster-search "A search answers in less than 200 ms"
Goal: ~/.wholeloop/projects/dates-5b0e7c91d2/work/faster-search/goal.md
Sections: Goal, Measure, Guardrails, Limits
Next: write its measure and limits with the person, then run wl goal check faster-search
```

**Read the number once**, before anybody agrees to it. A number that cannot be read is no goal:

```text
$ wl goal check faster-search
search-time: 340 now, read 3 times between 340 and 340. The goal is at most 200.
search-errors: 0 now, and it has to stay at most 0.
A gain of less than 10 does not count. At most 5 attempts, until 2027-01-31.
Next: show it to the person. When they agree, run wl goal approve faster-search
```

**Agree it, and see how it goes:**

```text
$ wl goal approve faster-search
Agreed: faster-search, from 340 to at most 200, in at most 5 attempts until 2027-01-31.
Next: /wl-goal faster-search plans the first attempt. wl goal faster-search says how far it is.
```

```text
$ wl goal
faster-search  search-time: 340. The goal is at most 200. 0 of 5 attempts, until 2027-01-31.
```

## Options

<!-- generated: options -->

### wl goal start

Open the document of a goal: a result, the number that shows it and its limits.

```text
wl goal start <slug> "<what should be true>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/goal-start@1`.

### wl goal check

Say what the document still needs, and read its number once.

```text
wl goal check <slug> [--metric <name> --value "<number>"] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--metric <name>` | A number of the goal that only a person can read. | A person has to read the number |
| `--value "<number>"` | What it is now, with its unit. | Always with `--metric` |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/goal-check@1`.

### wl goal approve

Agree the goal. From then on its number is read by wl alone.

```text
wl goal approve <slug> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/goal-approve@1`.

### wl goal

Say how far each goal is, or tell one with its attempts.

```text
wl goal [<slug>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<slug>` | One goal. Without it, all the open ones. | You ask about one |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/goals@1` or `wholeloop/goal@1`.

### wl goal --continue

Try again after a goal stopped for lack of gains.

```text
wl goal <slug> --continue "<idea>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--continue "<idea>"` | What to try next. | You have the next thing to try |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/plan-start@1`.

### wl goal --allow

Let an attempt go on although it changed a file that measures the goal.

```text
wl goal <slug> --allow <attempt> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--allow <attempt>` | The attempt that you looked at. | An attempt touched what reads the number, and you saw that it is right |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/goal-allow@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | The number could not be read, so nobody can agree the goal yet. | Correct what reads the number, and check it again |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Work towards a goal](../../guides/goals.md) · [How a result is measured](../measures.md)

<!-- navigation: npm run docs writes it -->

---

[← wl drop](drop.md) · [All the pages](../../pages.md) · [wl release →](release.md)
