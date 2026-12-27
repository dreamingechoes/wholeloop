<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl discover**

# wl discover

Research a question into a sourced brief, within a token budget.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl discover start](#wl-discover-start)
- [wl discover angle](#wl-discover-angle)
- [wl discover run](#wl-discover-run)
- [wl discover ask](#wl-discover-ask)
- [wl discover check](#wl-discover-check)
- [wl discover finish](#wl-discover-finish)
- [wl discover verify](#wl-discover-verify)
- [wl discover result](#wl-discover-result)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl discover start

Open a question, with its budget and the places where its answer can be.

```text
wl discover start <slug> "<question>" [--sources <names>] [--guide <name>] [--json]
```

| Option | What it does |
| --- | --- |
| `--sources <names>` | The only places to look, separated by commas. Without it, those of research-sources. |
| `--guide <name>` | The guide that the model reads for this step. Without it, the one of its settings. |
| `<name>` | The name of the reader. Without it, wl lists the ones that there are. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/discover-start@1`.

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

## wl discover angle

List the readers of a question, add one, or leave one out.

```text
wl discover angle <slug> [<name>] [--source <source> "<question>"] [--skip "<why>"] [--json]
```

| Option | What it does |
| --- | --- |
| `<name>` | The name of the reader. Without it, wl lists the ones that there are. |
| `--source <source>` | The source that this reader looks at. Its question goes after it. |
| `--skip "<why>"` | Leave that reader out, and say why. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/discover-angles@1`.

## wl discover run

Send every reader at the same time, each one to its source.

```text
wl discover run <slug> [--client <id>] [--model <id>] [--json]
```

| Option | What it does |
| --- | --- |
| `--client <id>` | The client for this time. Without it, the one of your settings. |
| `--model <id>` | The model for this time. Without it, the one of your settings. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/discover-run@1`.

## wl discover ask

Ask one connected source, such as your analytics, and print its answer as data.

```text
wl discover ask <slug> <source> "<query>" [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/discover-ask@1`.

## wl discover check

Say how much of the budget is spent, and whether to go on.

```text
wl discover check <slug> [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/discover-check@1`.

```text
$ wl discover check date-formats
The budget of 30.0k output tokens cannot be checked here: no session was recorded with it, and no
client session in this repository covers it.
Next: keep to 3 research rounds in all, then write up the brief and run
wl discover finish date-formats.
```

## wl discover finish

Check the sources of the brief and record it.

```text
wl discover finish <slug> [--without <source> --note "<why>"] [--json]
```

| Option | What it does |
| --- | --- |
| `--without <source>` | A required source that could not be used. It needs --note. |
| `--note "<why>"` | The reason, in your words. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/discover-finish@1`.

```text
$ wl discover finish date-formats
Brief finished: ~/.wholeloop/projects/dates-5b0e7c91d2/work/date-formats/brief.md (1 finding, 1
unknown; budget 30.0k, spend not readable)
Next: show the person the answer and the unknowns. Nothing else is needed. If they want to go on,
now or later: /wl-frame --from date-formats <problem> frames a problem from it, and /wl-plan --from
date-formats <idea> plans from it. Once they choose, go on with that step in this turn.
```

## wl discover verify

Have another model look for each finding in its source.

```text
wl discover verify <slug> [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/discover-verify@1`.

## wl discover result

Correct what that check said about one finding, once somebody looked.

```text
wl discover result <slug> <finding|answer> <supported|unsupported|unchecked>
                   [--note "<what the source says>"] [--json]
```

| Option | What it does |
| --- | --- |
| `--note "<what the source says>"` | What the source says instead. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/discover-result@1`.

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | A source or a reader did not answer. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl cost](cost.md) · [All the pages](../../pages.md) · [wl frame →](frame.md)
