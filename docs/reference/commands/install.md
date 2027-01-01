<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl install**

# wl install

> **In short.** Puts the skills of `wl` in your coding client, and lets the client write in the folder where plans and
> builds are.

<!-- generated: usage -->

```text
wl install <client> [--scope user|project] [--json]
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

- Once for each client that you use.
- After a new version of `wl`, so that the skills are the ones of that version.

## In your client

You need it before any skill works, so run it in a terminal. Then open a new session, because a client reads its skills
when it starts.

## In a terminal

```text
$ wl install claude
Installed wl-build, wl-discover, wl-frame, wl-goal, wl-learn, wl-plan, wl-qa, wl-review, wl-rollout,
wl-setup and wl-view for Claude Code (user scope).
To let them run wl without asking each time, add this rule to ~/.claude/settings.json:
  { "permissions": { "allow": ["Bash(wl:*)"] } }
Allowed Claude Code to edit ~/.wholeloop/projects, where the specs and build checkouts live. Added
to ~/.claude/settings.json:
  "permissions": { "additionalDirectories": ["~/.wholeloop/projects"] }
Restart Claude Code, then try: /wl-plan <idea>
```

It changes one line in the settings of the client, says which one, and keeps the rest as it was. Your own version of a
skill is not replaced: if you edited one, `wl` leaves it and says so.

**Only for one project.** The skills go inside the repository, so everybody who opens it has them:

```sh
wl install codex --scope project
```

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `<client>` | One of claude, codex, opencode. Experimental: opencode. | Always: it is the client that you use |
| `--scope user\|project` | user, for all your repositories, or project, for this one. Without it, user. | Your team shares the skills through the repository |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/install@1`.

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

**Related:** [The skills](../skills.md) · [`wl uninstall`](uninstall.md) ·
[What a client can reach](../files.md#what-a-client-can-reach)

<!-- navigation: npm run docs writes it -->

---

[← wl doctor](doctor.md) · [All the pages](../../pages.md) · [wl uninstall →](uninstall.md)
