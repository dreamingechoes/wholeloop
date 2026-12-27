<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl install**

# wl install

Install the skills into a coding agent.

Copy the skills of wl to a client, and print the rule that lets it run wl without asking.

```text
wl install <client> [--scope user|project] [--json]
```

| Option | What it does |
| --- | --- |
| `<client>` | One of claude, codex, opencode. |
| `--scope user\|project` | user, for all your repositories, or project, for this one. Without it, user. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/install@1`.

```text
$ wl install claude
Installed wl-build, wl-discover, wl-frame, wl-goal, wl-learn, wl-plan, wl-review, wl-rollout,
wl-setup and wl-view for Claude Code (user scope).
To let them run wl without asking each time, add this rule to ~/.claude/settings.json:
  { "permissions": { "allow": ["Bash(wl:*)"] } }
Allowed Claude Code to edit ~/.wholeloop/projects, where the specs and build checkouts live. Added
to ~/.claude/settings.json:
  "permissions": { "additionalDirectories": ["~/.wholeloop/projects"] }
Restart Claude Code, then try: /wl-plan <idea>
```

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl doctor](doctor.md) · [All the pages](../../pages.md) · [wl uninstall →](uninstall.md)
