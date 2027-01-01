<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl frame**

# wl frame

> **In short.** Opens a problem and records what you decide about it: go ahead, wait or leave it.

<!-- generated: usage -->

```text
wl frame start
wl frame decide
wl frame decide --against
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

| You want | Run |
| --- | --- |
| To write what is wrong before you look for a solution | `/wl-frame`, in your client |
| To record what you decided | `wl frame decide` |
| To hear the best case against what you are about to decide | `wl frame decide --against` |

## In your client

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-frame <problem>` | `$wl-frame <problem>` | `@wl-frame <problem>` |

[Frame a problem](../../steps/frame.md) shows a complete one.

## In a terminal

**Open it.** It prints the file to write:

```text
$ wl frame start unreadable-dates "People do not understand our dates"
Problem: ~/.wholeloop/projects/dates-5b0e7c91d2/work/unreadable-dates/problem.md
Sections: Problem, Owner, Evidence, Unknowns, Success measure
Guide: ~/.wholeloop/projects/dates-5b0e7c91d2/work/unreadable-dates/guide.md (standard)
Next: write the problem at that path as the framing guide says, ask the person to decide, then run
wl frame decide unreadable-dates go|hold|drop --note "<why>"
```

**Decide:**

```text
$ wl frame decide unreadable-dates go --note "Support answers this every week"
Go ahead with unreadable-dates: Support answers this every week
Next: plan it now with /wl-plan --from unreadable-dates <idea>, in this turn, up to its approval.
```

**Hear the other side first.** It takes a minute, and records only that you read it:

```sh
wl frame decide unreadable-dates --against go
```

## Options

<!-- generated: options -->

### wl frame start

Open the document that says what is wrong, before anybody plans a solution.

```text
wl frame start <slug> [--from <brief>] [--guide <name>] "<problem>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--from <brief>` | The brief of a research that this problem comes from. | You researched it first, and its facts should come along |
| `--guide <name>` | The guide that the model reads for this step. Without it, the one of its settings. | This change needs more care, or less |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/frame-start@1`.

### wl frame decide

Record your decision about the problem. The document has to be complete.

```text
wl frame decide <slug> go|hold|drop --note "<why>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--note "<why>"` | Why you decide so. It stays with the decision. | Always: the reason is what you will want in six months |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/frame-decide@1`.

### wl frame decide --against

Hear the case against a decision before you take it.

```text
wl frame decide <slug> --against go|hold|drop [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--against go\|hold\|drop` | The decision that you are about to take: go, hold or drop. | You are very sure, or whoever gathered the evidence already had an opinion |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/case-against@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | Nobody could write the case. | Decide without it, or try again with another client in `against-client` |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Frame a problem](../../steps/frame.md) · [Which decisions are yours](../decisions.md)

<!-- navigation: npm run docs writes it -->

---

[← wl discover](discover.md) · [All the pages](../../pages.md) · [wl plan →](plan.md)
