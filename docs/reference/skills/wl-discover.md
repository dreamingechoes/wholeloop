<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Skills](../skills.md) › **wl-discover**

# wl-discover

> **In short.** It answers a question about your project, with the source of each fact, and says what nobody knows.

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-discover <question>` | `$wl-discover <question>` | `@wl-discover <question>` |

<!-- contents: npm run docs writes them -->
## Table of contents

- [Three ways to ask](#three-ways-to-ask)
- [What it asks you](#what-it-asks-you)
- [What it leaves](#what-it-leaves)
- [What it never does](#what-it-never-does)
<!-- end of the contents -->

## Three ways to ask

They are written as in Claude Code. In the others, change only the first sign.

### Understand how something works

```text
/wl-discover How do we decide whether a customer pays taxes?
```

It reads the code and its history, and cites the lines.

### Know something before you decide

```text
/wl-discover How many people use the export? I am thinking of removing it.
```

It looks in the places that you connected, such as your analytics.

### Look only in some places

```text
/wl-discover Which date formats do we use? Look only in the repository.
```

It does not go to the web.

## What it asks you

| It can ask | Why |
| --- | --- |
| Do you mean this part or that one? | It would look in another place |
| Who would know this? | It is not written anywhere, and that person can be a source |

## What it leaves

A page with the answer, the findings with their sources, and the unknowns.
[What it leaves](../../steps/research.md#what-it-leaves) shows one.

## What it never does

- It does not propose a solution.
- It does not cite something that it did not read.
- It does not go over its budget: it stops and writes what it has.

**Related:** [Research a question](../../steps/research.md) · [`wl discover`](../commands/discover.md)

<!-- navigation: npm run docs writes it -->

---

[← wl-setup](wl-setup.md) · [All the pages](../../pages.md) · [wl-frame →](wl-frame.md)
