<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl uninstall**

# wl uninstall

Remove the skills that wl install wrote.

Take out of a client what wl install wrote. What you changed yourself stays.

```text
wl uninstall <client> [--scope user|project] [--json]
```

| Option | What it does |
| --- | --- |
| `<client>` | One of claude, codex, opencode. |
| `--scope user\|project` | The scope that you installed: user or project. Without it, user. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/uninstall@1`.

```text
$ wl uninstall claude
Removed 17 wholeloop files for Claude Code (user scope).
Kept ~/.claude/settings.json: the entry for ~/.wholeloop/projects was edited after installation.
Remove it by hand if you do not want it.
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

[← wl install](install.md) · [All the pages](../../pages.md) · [wl next →](next.md)
