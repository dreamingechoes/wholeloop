<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl prepare**

# wl prepare

Hand preparation to a repository skill and record its local draft.

Say which skill of the repository writes a draft, and record the draft when it is there.

```text
wl prepare <slug> <point> [--activity <name>] [--json]
```

| Option | What it does |
| --- | --- |
| `<point>` | What the draft is for, as you bound it, such as comms.customers. |
| `--activity <name>` | The step of the launch that it belongs to, when there are several. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/prepare@1`.

```text
$ wl prepare clear-dates comms.customers
Use repository skill release-notes for comms.customers. Read .claude/skills/release-notes/SKILL.md.
Save its prepared draft to
~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates/prepared/comms.customers.md, then run
wl prepare clear-dates comms.customers.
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

[← wl review](review.md) · [All the pages](../../pages.md) · [wl pr →](pr.md)
