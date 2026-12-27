<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl doctor**

# wl doctor

Check that wl, the skills and the store are ready.

Say whether wl, its skills and its store are ready, and what to do about each problem.

```text
wl doctor [<client> | --all] [--json]
```

| Option | What it does |
| --- | --- |
| `<client>` | Look at one client in more detail, such as whether its records can be read. |
| `--all` | Look at every client and at what is optional too, such as tools and left worktrees. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/doctor@1`.

```text
$ wl doctor
In the way
  Nothing.

Ready
  ✓ wl          0.1.0, on your PATH
  ✓ clients     claude: skills, rule and folder
  ✓ store       ~/.local/share/wholeloop
  ✓ headless    claude for the plan and the build
  ✓ repository  github signed in, 0 sources of rules
  ✓ recipes     19 loaded, 3 fit this repository: wl config detect
  ✓ decisions   yours, because this is your own terminal.

wl doctor --all shows every check. wl doctor <client> looks at one client.
```

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | Something needs your attention. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl setup](setup.md) · [All the pages](../../pages.md) · [wl install →](install.md)
