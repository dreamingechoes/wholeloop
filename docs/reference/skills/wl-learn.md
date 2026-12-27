<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Skills](../skills.md) › **wl-learn**

# wl-learn

> **In short.** It shows what a change did next to what it was for, and asks you what to do with it. Without a name, it
> shows what repeats in all your changes.

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-learn clear-dates` | `$wl-learn clear-dates` | `@wl-learn clear-dates` |

<!-- contents: npm run docs writes them -->
## Table of contents

- [Three ways to ask](#three-ways-to-ask)
- [What it asks you](#what-it-asks-you)
- [What it leaves](#what-it-leaves)
- [What it never does](#what-it-never-does)
<!-- end of the contents -->

## Three ways to ask

They are written as in Claude Code. In the others, change only the first sign.

### Judge a change on its day

```text
/wl-learn clear-dates
```

It runs the checks, reads the numbers and asks for the rest.

### Judge something that was not built with `wl`

```text
/wl-learn 142 It was meant to bring more readers to the archive.
```

It asks how you would know, and then the same.

### See what repeats

```text
/wl-learn
```

It lists the lessons of your work, with their evidence.

## What it asks you

| It can ask | Why |
| --- | --- |
| What did you see? | Some things only a person can look at |
| Keep, iterate or remove? And why? | The reason goes to the next plan |

## What it leaves

Each number before and after, and your decision. To iterate or to remove, it goes on with the plan of the next change.

## What it never does

- It does not decide for you, also when the numbers are clear.
- It does not say a number that nobody read.
- It does not apply a lesson: it proposes it.

**Related:** [Learn from a change](../../steps/learn.md) · [Learn from what repeats](../../guides/lessons.md) ·
[`wl learn`](../commands/learn.md)

<!-- navigation: npm run docs writes it -->

---

[← wl-rollout](wl-rollout.md) · [All the pages](../../pages.md) · [wl-goal →](wl-goal.md)
