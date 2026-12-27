<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Skills](../skills.md) › **wl-view**

# wl-view

> **In short.** It opens a page with all your work, in every project, with what needs you first.

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-view` | `$wl-view` | `@wl-view` |

<!-- contents: npm run docs writes them -->
## Table of contents

- [Three ways to ask](#three-ways-to-ask)
- [What it asks you](#what-it-asks-you)
- [What it leaves](#what-it-leaves)
- [What it never does](#what-it-never-does)
<!-- end of the contents -->

## Three ways to ask

They are written as in Claude Code. In the others, change only the first sign.

### See everything

```text
/wl-view
```

The page opens in your browser.

### Go to one change

```text
/wl-view clear-dates
```

The page opens at that change.

### Do what the page says

```text
wl run clear-dates --reply "Yes, with its whole name"
```

You copy a command from the page and paste it in the conversation.

## What it asks you

| It can ask | Why |
| --- | --- |
| Nothing | Unless a command that you paste has a gap, such as `<answer>` |

## What it leaves

Nothing. It only shows. The page is a file in your computer, and sends nothing.

## What it never does

- It does not read the page aloud: you have it in front.
- It does not start any work.

**Related:** [See all your work in a page](../../guides/view.md) · [`wl view`](../commands/view.md)

<!-- navigation: npm run docs writes it -->

---

[← wl-goal](wl-goal.md) · [All the pages](../../pages.md) · [Settings →](../settings.md)
