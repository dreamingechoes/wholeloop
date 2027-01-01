<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl uninstall**

# wl uninstall

> **In short.** Takes the skills of `wl` out of a client, with the permission that it added. Your work and your settings
> stay.

<!-- generated: usage -->

```text
wl uninstall <client> [--scope user|project] [--json]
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

- You no longer use that client, or `wl` in it.
- You want to install the skills only in some projects.

## In your client

Run it in a terminal. The sessions that are open keep the skills until you close them.

## In a terminal

```text
$ wl uninstall claude
Removed 18 wholeloop files for Claude Code (user scope).
Kept ~/.claude/settings.json: the entry for ~/.wholeloop/projects was edited after installation.
Remove it by hand if you do not want it.
```

It removes only what `wl install` put there. A skill that you edited stays.

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `<client>` | One of claude, codex, opencode. Experimental: opencode. | Always |
| `--scope user\|project` | The scope that you installed: user or project. Without it, user. | You installed it with that scope |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/uninstall@1`.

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

**Related:** [`wl install`](install.md) · [Where files are](../files.md)

<!-- navigation: npm run docs writes it -->

---

[← wl install](install.md) · [All the pages](../../pages.md) · [wl next →](next.md)
