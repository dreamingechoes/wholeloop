<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Skills](../skills.md) › **wl-review**

# wl-review

> **In short.** It reads a change that it did not write, next to what was asked for, and tells you each problem with its
> line.

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-review clear-dates` | `$wl-review clear-dates` | `@wl-review clear-dates` |

<!-- contents: npm run docs writes them -->
## Table of contents

- [Three ways to ask](#three-ways-to-ask)
- [What it asks you](#what-it-asks-you)
- [What it leaves](#what-it-leaves)
- [What it never does](#what-it-never-does)
<!-- end of the contents -->

## Three ways to ask

They are written as in Claude Code. In the others, change only the first sign.

### Review a change of yours, in a new session

```text
/wl-review clear-dates
```

It has the plan and the evidence.

### Review the pull request of a teammate

```text
/wl-review 142
```

It has its description, its commits and the rules of the repository.

### Have several readers

```text
/wl-review clear-dates from several angles
```

One for each question, at the same time.

## What it asks you

| It can ask | Why |
| --- | --- |
| Nothing, usually | It has what it needs in the change |
| Do you want to publish it? | Only you can, and from your terminal |

## What it leaves

A list of problems, or none. You decide what is corrected and whether anything is published.

## What it never does

- It does not edit a file.
- It does not approve, merge or resolve a comment.
- It does not report a taste: only what it can point at.

**Related:** [Review a change](../../steps/review.md) · [Review from several angles](../../guides/angles.md) ·
[`wl review`](../commands/review.md)

<!-- navigation: npm run docs writes it -->

---

[← wl-build](wl-build.md) · [All the pages](../../pages.md) · [wl-rollout →](wl-rollout.md)
