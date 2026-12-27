<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Skills](../skills.md) › **wl-rollout**

# wl-rollout

> **In short.** It goes with you while a change reaches more people, step by step, and keeps the evidence of each one.

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-rollout clear-dates` | `$wl-rollout clear-dates` | `@wl-rollout clear-dates` |

<!-- contents: npm run docs writes them -->
## Table of contents

- [Three ways to ask](#three-ways-to-ask)
- [What it asks you](#what-it-asks-you)
- [What it leaves](#what-it-leaves)
- [What it never does](#what-it-never-does)
<!-- end of the contents -->

## Three ways to ask

They are written as in Claude Code. In the others, change only the first sign.

### Take the next step

```text
/wl-rollout clear-dates
```

It reads the flag and the numbers, and asks you.

### Roll out something that `wl` did not build

```text
/wl-rollout 142 The flag is new-search. First 10%, then everybody.
```

It writes the steps with you first.

### Go back

```text
/wl-rollout clear-dates Roll back. The total is wrong for two customers.
```

It says what to change in the flag, and keeps why.

## What it asks you

| It can ask | Why |
| --- | --- |
| Widen, hold or roll back? And why? | Each step is yours |
| What did you see? | A condition of the step needs your eyes |

## What it leaves

Who had the change and since when, the reason of each step, and the drafts of the messages.

## What it never does

- It does not change the flag: you do.
- It does not send a message.
- It does not count a step until the flag says the new number.

**Related:** [Release a change](../../steps/release.md) · [`wl rollout`](../commands/rollout.md)

<!-- navigation: npm run docs writes it -->

---

[← wl-review](wl-review.md) · [All the pages](../../pages.md) · [wl-learn →](wl-learn.md)
