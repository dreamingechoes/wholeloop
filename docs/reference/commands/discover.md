<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl discover**

# wl discover

> **In short.** Opens a question, looks after its budget and accepts the answer only when each fact has its source. The
> model does the research.

<!-- generated: usage -->

```text
wl discover start
wl discover angle
wl discover run
wl discover ask
wl discover check
wl discover finish
wl discover verify
wl discover result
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
| To ask something about your project | `/wl-discover`, in your client |
| To write the answer by hand | `wl discover start`, then `wl discover finish` |
| A reader for each source, at the same time | `wl discover angle`, then `wl discover run` |
| Another model to read the sources again | `wl discover verify` |

## In your client

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-discover <question>` | `$wl-discover <question>` | `@wl-discover <question>` |

The skill runs all of these. [Research a question](../../steps/research.md) shows a complete one.

## In a terminal

**Open the question.** It prints the file to write and what it can spend:

```text
$ wl discover start date-formats "Which date formats do we use?"
Brief: ~/.wholeloop/projects/dates-5b0e7c91d2/work/date-formats/brief.md
Sections: Question, Answer, Findings, Unknowns
Guide: ~/.wholeloop/projects/dates-5b0e7c91d2/work/date-formats/guide.md (standard)
Budget: 30.0k output tokens (research-budget)
Usually: unknown, because wl does not run inside a client here
Next: research as the research guide says, run wl discover check date-formats between rounds, write
the brief at that path, then run wl discover finish date-formats
```

**Look at the budget.** In a client, it says how much is left:

```text
$ wl discover check date-formats
The budget of 30.0k output tokens cannot be checked here: no session was recorded with it, and no
client session in this repository covers it.
Next: keep to 3 research rounds in all, then write up the brief and run
wl discover finish date-formats.
```

**Finish it:**

```text
$ wl discover finish date-formats
Brief finished: ~/.wholeloop/projects/dates-5b0e7c91d2/work/date-formats/brief.md (1 finding, 1
unknown; budget 30.0k, spend not readable)
Next: show the person the answer and the unknowns. Nothing else is needed. If they want to go on,
now or later: /wl-frame --from date-formats <problem> frames a problem from it, and /wl-plan --from
date-formats <idea> plans from it. Once they choose, go on with that step in this turn.
```

## Options

<!-- generated: options -->

### wl discover start

Open a question, with its budget and the places where its answer can be.

```text
wl discover start <slug> "<question>" [--sources <names>] [--guide <name>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--sources <names>` | The only places to look, separated by commas. Without it, those of research-sources. | You know where the answer is, or where it is not |
| `--guide <name>` | The guide that the model reads for this step. Without it, the one of its settings. | This change needs more care, or less |
| `<name>` | The name of the reader. Without it, wl lists the ones that there are. | You want one reader and not all of them |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/discover-start@1`.

### wl discover angle

List the readers of a question, add one, or leave one out.

```text
wl discover angle <slug> [<name>] [--source <source> "<question>"] [--skip "<why>"] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `<name>` | The name of the reader. Without it, wl lists the ones that there are. | Always: it is how you will call that reader |
| `--source <source>` | The source that this reader looks at. Its question goes after it. | Always: a reader looks in one place |
| `--skip "<why>"` | Leave that reader out, and say why. | A question is no longer needed, and the brief should say why |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/discover-angles@1`.

### wl discover run

Send every reader at the same time, each one to its source.

```text
wl discover run <slug> [--client <id>] [--model <id>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--client <id>` | The client for this time. Without it, the one of your settings. | Another client does this kind of work better |
| `--model <id>` | The model for this time. Without it, the one of your settings. | This piece of work needs a better model, or a cheaper one |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/discover-run@1`.

### wl discover ask

Ask one connected source, such as your analytics, and print its answer as data.

```text
wl discover ask <slug> <source> "<query>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/discover-ask@1`.

### wl discover check

Say how much of the budget is spent, and whether to go on.

```text
wl discover check <slug> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/discover-check@1`.

### wl discover finish

Check the sources of the brief and record it.

```text
wl discover finish <slug> [--without <source> --note "<why>"] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--without <source>` | A required source that could not be used. It needs --note. | A source that your team requires cannot answer today |
| `--note "<why>"` | The reason, in your words. | Always with `--without` |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/discover-finish@1`.

### wl discover verify

Have another model look for each finding in its source.

```text
wl discover verify <slug> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/discover-verify@1`.

### wl discover result

Correct what that check said about one finding, once somebody looked.

```text
wl discover result <slug> <finding|answer> <supported|unsupported|unchecked>
                   [--note "<what the source says>"] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--note "<what the source says>"` | What the source says instead. | The source says something else than the finding |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/discover-result@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | A source or a reader did not answer. | Ask that source again, or finish without it and say why |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Research a question](../../steps/research.md) · [How a research is checked](../research.md) ·
[Connect a source](../../extending/research-source.md)

<!-- navigation: npm run docs writes it -->

---

[← wl cost](cost.md) · [All the pages](../../pages.md) · [wl frame →](frame.md)
