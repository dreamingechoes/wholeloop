<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl frame**

# wl frame

Frame a problem, and record whether to go ahead, hold or drop it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl frame start](#wl-frame-start)
- [wl frame decide](#wl-frame-decide)
- [wl frame decide --against](#wl-frame-decide---against)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl frame start

Open the document that says what is wrong, before anybody plans a solution.

```text
wl frame start <slug> [--from <brief>] [--guide <name>] "<problem>" [--json]
```

| Option | What it does |
| --- | --- |
| `--from <brief>` | The brief of a research that this problem comes from. |
| `--guide <name>` | The guide that the model reads for this step. Without it, the one of its settings. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/frame-start@1`.

```text
$ wl frame start unreadable-dates "People do not understand our dates"
Problem: ~/.wholeloop/projects/dates-5b0e7c91d2/work/unreadable-dates/problem.md
Sections: Problem, Owner, Evidence, Unknowns, Success measure
Guide: ~/.wholeloop/projects/dates-5b0e7c91d2/work/unreadable-dates/guide.md (standard)
Next: write the problem at that path as the framing guide says, ask the person to decide, then run
wl frame decide unreadable-dates go|hold|drop --note "<why>"
```

## wl frame decide

Record your decision about the problem. The document has to be complete.

```text
wl frame decide <slug> go|hold|drop --note "<why>" [--json]
```

| Option | What it does |
| --- | --- |
| `--note "<why>"` | Why you decide so. It stays with the decision. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/frame-decide@1`.

```text
$ wl frame decide unreadable-dates go --note "Support answers this every week"
Go ahead with unreadable-dates: Support answers this every week
Next: plan it now with /wl-plan --from unreadable-dates <idea>, in this turn, up to its approval.
```

## wl frame decide --against

Hear the case against a decision before you take it.

```text
wl frame decide <slug> --against go|hold|drop [--json]
```

| Option | What it does |
| --- | --- |
| `--against go\|hold\|drop` | The decision that you are about to take: go, hold or drop. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/case-against@1`.

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | Nobody could write the case. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl discover](discover.md) · [All the pages](../../pages.md) · [wl plan →](plan.md)
