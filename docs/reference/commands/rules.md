<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl rules**

# wl rules

Show the repository's guidance, templates, ownership and skills.

List what the repository says about how to work, in the order that wl follows.

```text
wl rules [--step plan|build|commit|pr|release|review] [--for <slug>] [--json]
```

| Option | What it does |
| --- | --- |
| `--step plan\|build\|commit\|pr\|release\|review` | Only what that step needs. |
| `--for <slug>` | Only what applies to the paths of that piece of work. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/rules@1`.

```text
$ wl rules
guidance: AGENTS.md
guidance: .wholeloop/config.json · settings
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

[← wl guides](guides.md) · [All the pages](../../pages.md) · [wl template →](template.md)
