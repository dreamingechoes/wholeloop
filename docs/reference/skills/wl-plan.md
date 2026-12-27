<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Skills](../skills.md) › **wl-plan**

# wl-plan

> **In short.** It turns an idea into a plan of less than a page, where each promise says how it will be proven, and
> waits for your yes.

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-plan <idea>` | `$wl-plan <idea>` | `@wl-plan <idea>` |

<!-- contents: npm run docs writes them -->
## Table of contents

- [Three ways to ask](#three-ways-to-ask)
- [What it asks you](#what-it-asks-you)
- [What it leaves](#what-it-leaves)
- [What it never does](#what-it-never-does)
<!-- end of the contents -->

## Three ways to ask

They are written as in Claude Code. In the others, change only the first sign.

### Plan something new

```text
/wl-plan Show the dates of an invoice as 7 December 2026
```

It reads the code and asks what is missing.

### Start from an issue

```text
/wl-plan issue 31
```

It keeps the criteria of the issue as they are written.

### Plan something large

```text
/wl-plan Everybody understands an invoice, in several changes
```

It divides it into [small changes](../../steps/slice.md).

## What it asks you

| It can ask | Why |
| --- | --- |
| Is it only here, or also there? | It is the difference between one file and five |
| What should happen in this rare case? | The code does not say it, and somebody will find it |

## What it leaves

A plan with its goal, up to seven criteria, how you will know that it helped, and what stays out.
[What it leaves](../../steps/plan.md#what-it-leaves) explains each part.

## What it never does

- It does not write code.
- It does not approve its own plan.
- It does not hide what it chose for you: it is in a list, before the question.

**Related:** [Plan a change](../../steps/plan.md) · [Split a large idea](../../steps/slice.md) ·
[`wl plan`](../commands/plan.md)

<!-- navigation: npm run docs writes it -->

---

[← wl-frame](wl-frame.md) · [All the pages](../../pages.md) · [wl-build →](wl-build.md)
