<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Skills](../skills.md) › **wl-setup**

# wl-setup

> **In short.** It gets a repository ready. It finds out what it can, asks you the rest in one message, and sets what
> you answer.

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-setup` | `$wl-setup` | `@wl-setup` |

<!-- contents: npm run docs writes them -->
## Table of contents

- [Three ways to ask](#three-ways-to-ask)
- [What it asks you](#what-it-asks-you)
- [What it leaves](#what-it-leaves)
- [What it never does](#what-it-never-does)
<!-- end of the contents -->

## Three ways to ask

They are written as in Claude Code. In the others, change only the first sign.

### Prepare this project

```text
/wl-setup
```

It asks how much `wl` decides alone, who does each kind of work, and what it did not find.

### Use other values

```text
/wl-setup We already have settings here. I want to change who reviews.
```

It shows what is set and changes only that.

### Correct a check that is wrong

```text
/wl-setup The tests are run with make verify, and not with npm.
```

It proposes the command, and tries it if you want.

## What it asks you

| It can ask | Why |
| --- | --- |
| How much should be decided without you? | You can start by approving everything. It changes with one command |
| Which command proves that a change works? | It is what every build has to pass. Only if it did not find it |
| Which client and which model do each kind of work? | Only if you have more than one |

## What it leaves

The settings that you accepted, and nothing else. It shows them before it writes them, and offers a trial that proves
that a build can work here.

## What it never does

- It does not choose for you how much is decided alone.
- It does not ask for a key or a password. When a tool needs one, it names the variable.
- It does not edit the settings by hand.

**Related:** [`wl setup`](../commands/setup.md) · [Getting started](../../getting-started.md)

<!-- navigation: npm run docs writes it -->

---

[← Skills](../skills.md) · [All the pages](../../pages.md) · [wl-discover →](wl-discover.md)
