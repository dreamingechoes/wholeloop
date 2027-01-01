<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl prepare**

# wl prepare

> **In short.** Writes the draft of something that a person or another tool will send, such as a message for your
> customers.

<!-- generated: usage -->

```text
wl prepare <slug> <point> [--activity <name>] [--json]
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

- A release has to be told to somebody, and your repository says how to write it.
- A plan has messages under *Launch*, and you want to read them before the day.

## In your client

The skill of the rollout does it when the plan has messages. You can also ask:

```text
Prepare the message for our customers about clear-dates.
```

## In a terminal

First say once who writes it: a skill of your repository, a command or a person. Then ask for the draft:

```text
$ wl prepare clear-dates comms.customers
Use repository skill release-notes for comms.customers. Read .claude/skills/release-notes/SKILL.md.
Save its prepared draft to
~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates/prepared/comms.customers.md, then run
wl prepare clear-dates comms.customers.
```

`wl` never sends it. Send it yourself, and record it with
`wl rollout clear-dates --sent customers --note "<where and when>"`.

## Options

<!-- generated: options -->

| Option | What it does | When you want it |
| --- | --- | --- |
| `<point>` | What the draft is for, as you bound it, such as comms.customers. | Always: it says which message |
| `--activity <name>` | The step of the launch that it belongs to, when there are several. | Your launch has several steps, each with its message |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/prepare@1`.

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

**Related:** [Release a change](../../steps/release.md) · [Follow a launch](../../guides/launch.md) ·
[`wl config bind`](config.md#wl-config-bind)

<!-- navigation: npm run docs writes it -->

---

[← wl review](review.md) · [All the pages](../../pages.md) · [wl pr →](pr.md)
