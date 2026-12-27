<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Skills](../skills.md) › **wl-build**

# wl-build

> **In short.** It writes an approved change in a folder of its own, corrects it until everything passes, and shows it
> to you. After your yes, it commits it and opens the draft.

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-build clear-dates` | `$wl-build clear-dates` | `@wl-build clear-dates` |

<!-- contents: npm run docs writes them -->
## Table of contents

- [Three ways to ask](#three-ways-to-ask)
- [What it asks you](#what-it-asks-you)
- [What it leaves](#what-it-leaves)
- [What it never does](#what-it-never-does)
<!-- end of the contents -->

## Three ways to ask

They are written as in Claude Code. In the others, change only the first sign.

### Build an approved plan

```text
/wl-build clear-dates
```

It works until the checks pass, or until the attempts end.

### Correct what a review said

```text
/wl-build clear-dates Correct the first finding. The second is on purpose.
```

It opens the same branch again.

### Solve a conflict

```text
/wl-build clear-dates The pull request has conflicts with main.
```

It brings the main branch in, solves them and checks everything again.

## What it asks you

| It can ask | Why |
| --- | --- |
| Do you approve this, or do you want changes? | Nothing is committed before |
| The plan says one thing and the code another. Which one is right? | It does not change a plan that you approved without asking |

## What it leaves

A commit with exactly the files that passed, its evidence, and a draft pull request if you want it.

## What it never does

- It does not say that something passes unless `wl` saw it pass.
- It does not commit, push or switch branches by itself: `wl` does it.
- It does not make a test weaker so that it passes.

**Related:** [Build a change](../../steps/build.md) · [Open a pull request](../../steps/pull-request.md) ·
[`wl build`](../commands/build.md)

<!-- navigation: npm run docs writes it -->

---

[← wl-plan](wl-plan.md) · [All the pages](../../pages.md) · [wl-review →](wl-review.md)
