<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Skills](../skills.md) › **wl-frame**

# wl-frame

> **In short.** It writes a problem on one page, with its evidence, and asks you whether it is worth solving.

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-frame <problem>` | `$wl-frame <problem>` | `@wl-frame <problem>` |

<!-- contents: npm run docs writes them -->
## Table of contents

- [Three ways to ask](#three-ways-to-ask)
- [What it asks you](#what-it-asks-you)
- [What it leaves](#what-it-leaves)
- [What it never does](#what-it-never-does)
<!-- end of the contents -->

## Three ways to ask

They are written as in Claude Code. In the others, change only the first sign.

### Look at a request before you accept it

```text
/wl-frame Sales asks for an export button. I want to know what they need it for.
```

It looks for the problem behind the button.

### Start from what you researched

```text
/wl-frame --from date-formats
```

The facts of that research are the evidence.

### Doubt

```text
/wl-frame People leave at the payment. I am not sure that it is our fault.
```

It says what is not known, and may recommend to wait.

## What it asks you

| It can ask | Why |
| --- | --- |
| Who feels it, and who decides? | They are often two people |
| How would you notice that it is gone? | It is how the change will be judged |

## What it leaves

The problem, and your decision with its reason: go ahead, hold or drop. After *go*, it goes on with the plan unless you
say otherwise.

## What it never does

- It does not decide for you.
- It does not write a solution in the problem.
- It does not accept evidence without a source.

**Related:** [Frame a problem](../../steps/frame.md) · [`wl frame`](../commands/frame.md)

<!-- navigation: npm run docs writes it -->

---

[← wl-discover](wl-discover.md) · [All the pages](../../pages.md) · [wl-plan →](wl-plan.md)
