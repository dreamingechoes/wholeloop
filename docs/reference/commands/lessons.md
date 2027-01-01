<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl lessons**

# wl lessons

> **In short.** Shows what repeats in your work, such as a check that is always forgotten, with its evidence and what
> would solve it.

<!-- generated: usage -->

```text
wl lessons
wl lessons --retire
```

**Class:** [provisional](../stability.md)

<!-- end: usage -->

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you use it](#when-you-use-it)
- [In your client](#in-your-client)
- [In a terminal](#in-a-terminal)
- [Options](#options)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## When you use it

- Every few weeks, when you have some changes behind you.
- You have the feeling that the same thing fails again and again.

## In your client

Call the skill that learns without a name:

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-learn` | `$wl-learn` | `@wl-learn` |

It explains each one, and prepares the change of the rule or of the setting if you say so.

## In a terminal

```text
$ wl lessons
No pattern recurs in at least 2 of the 1 builds in this repository yet.
Looked for, in 1 builds and 1 decision after release: checks failing first, criteria failing first,
builds fixing their own check, criteria wl could not verify, builds out of attempts or followed up,
a failing base, changes sent back after release.
```

It needs some finished work to say anything. It only shows: nothing changes until you decide it.

## Options

<!-- generated: options -->

### wl lessons

Say what has happened in several pieces of work, and what to do about it.

```text
wl lessons [--all] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--all` | Look at every repository, and not only at this one. | You want to see your habits, and not those of a project |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/lessons@1`.

### wl lessons --retire

Stop repeating the notes of a build, because what they describe is corrected.

```text
wl lessons --retire <build> --note "<why>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--retire <build>` | The build with those notes. | Its notes speak of something that no longer exists |
| `--note "<why>"` | Why they no longer apply. | Always |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/lessons-retire@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Learn from what repeats](../../guides/lessons.md) ·
[Rules and templates](../../guides/rules-and-templates.md)

<!-- navigation: npm run docs writes it -->

---

[← wl learn](learn.md) · [All the pages](../../pages.md) · [wl clean →](clean.md)
