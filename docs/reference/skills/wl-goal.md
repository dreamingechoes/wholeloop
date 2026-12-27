<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Skills](../skills.md) › **wl-goal**

# wl-goal

> **In short.** It agrees with you a number that several changes will move, says how far it is, and plans the next
> attempt.

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-goal <result>` | `$wl-goal <result>` | `@wl-goal <result>` |

<!-- contents: npm run docs writes them -->
## Table of contents

- [Three ways to ask](#three-ways-to-ask)
- [What it asks you](#what-it-asks-you)
- [What it leaves](#what-it-leaves)
- [What it never does](#what-it-never-does)
<!-- end of the contents -->

## Three ways to ask

They are written as in Claude Code. In the others, change only the first sign.

### Agree a result

```text
/wl-goal A search answers in less than 200 ms
```

It looks for how to read that number, and proposes when to stop.

### See where you are

```text
/wl-goal faster-search
```

It shows the number after each attempt.

### Try again

```text
/wl-goal faster-search What should we try now?
```

It proposes something that nobody tried, and plans it.

## What it asks you

| It can ask | Why |
| --- | --- |
| What must not get worse meanwhile? | A number is easy to reach by breaking another one |
| How many attempts is it worth? | Without a limit, it never ends |

## What it leaves

A goal with its number, what must not get worse, and a limit. Each attempt is a [change](../../steps/plan.md) of its
own.

## What it never does

- It does not say that a goal is met: only a reading does.
- It does not change how it is measured without asking you.
- It does not work on two attempts at the same time.

**Related:** [Work towards a goal](../../guides/goals.md) · [`wl goal`](../commands/goal.md)

<!-- navigation: npm run docs writes it -->

---

[← wl-learn](wl-learn.md) · [All the pages](../../pages.md) · [wl-view →](wl-view.md)
