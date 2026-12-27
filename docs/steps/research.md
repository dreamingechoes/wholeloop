<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Research a question**

# Research a question

You get a brief of one page: what is known, where each fact comes from, and what nobody knows yet.

<!-- contents: npm run docs writes them -->
## Table of contents

- [At a glance](#at-a-glance)
- [When to use it, and when not to](#when-to-use-it-and-when-not-to)
- [How it works](#how-it-works)
- [Example](#example)
- [Options that matter](#options-that-matter)
- [What can go wrong](#what-can-go-wrong)
<!-- end of the contents -->

## At a glance

| | |
| --- | --- |
| Command | [`wl discover`](../reference/commands/discover.md) |
| Skill | `/wl-discover` in Claude Code, `$wl-discover` in Codex, `@wl-discover` in OpenCode |
| Reads | The repository, its history, the web and the [places that you connected](../extending/research-source.md) |
| Leaves | `brief.md`, with the question, the answer, the findings and the unknowns |
| You decide | What to do with the answer. Nothing waits for you |

## When to use it, and when not to

Use it when the next decision depends on a fact that nobody has written down: how something works today, how many
people use it, why it was made like that.

Do not use it when you already know what to change. [Plan it](plan.md) instead, because a plan reads the code that it needs.

## How it works

```mermaid
flowchart TB
  ask{{You ask}} --> look(Look in the sources):::think
  look --> spent[wl reads what it cost]
  spent -- budget left --> look
  spent -- enough --> write(Write the brief):::think
  write --> check[wl looks for a source in each finding]
  check -- one is missing --> write
  check -- all there --> brief[(The brief)]
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef think fill:#dbeafe,stroke:#1d4ed8,color:#0b1f4d
```

1. You ask a question in your words. `wl` opens the brief and shows the sources and the budget.
2. The model looks in the sources, in rounds. After each one, `wl` reads what it has spent.
3. When the budget is nearly spent, the model stops and writes what it has. The rest is an unknown.
4. `wl` accepts the brief when every finding names its source and that source exists.

## Example

In Claude Code. The words of a model change from one time to another:

> **You:** `/wl-discover Which date formats do we use?`
>
> **Claude:** **The code sets no date format of its own.** `dates.js:2` returns the day of an invoice exactly as it receives
> it, so the output is in whatever format the caller passes. […]
>
> **Still unknown:**
> - **What real callers pass:** the only caller in the repository is the test. […]
> - **What invoices should show:** I found no stated rule in the project files. You may know of one elsewhere.
>
> The research spent 1.6k of its 30.0k output token budget. […] A frame or a plan can start from it, now or later.

In a terminal, where you write the brief yourself:

```text
$ wl discover start date-formats "Which date formats do we use?"
Brief: ~/.wholeloop/projects/dates-5b0e7c91d2/work/date-formats/brief.md
Sections: Question, Answer, Findings, Unknowns
…
$ wl discover finish date-formats
Brief finished: ~/.wholeloop/projects/dates-5b0e7c91d2/work/date-formats/brief.md (1 finding, 1
unknown; budget 30.0k, spend not readable)
…
```

A finding is one line with its source, and that source can be opened:

```markdown
- Invoices write the day as it is stored. Source: dates.js, line 2.
```

## Options that matter

| Option or setting | What it changes |
| --- | --- |
| `--sources repository,web` | Where this question looks. Without it, in every connected place |
| `research-budget` | How many output tokens it can spend |
| `research-angles on` | Each source gets [a reader of its own](../reference/research.md#one-reader-for-each-source), all at the same time |
| `verify-research on` | Another model [reads the sources again](../reference/research.md#a-second-model-that-reads-the-sources) when the brief is finished |

All of them: [`wl discover`](../reference/commands/discover.md) and [its settings](../reference/settings/plans.md).

## What can go wrong

| Message | What to do |
| --- | --- |
| `The brief cannot be finished yet:` | The list says which section or which source is missing. Complete it and finish it again |
| `… is still being researched.` | You started a frame or a plan from it too early. Finish the brief first |
| `Unknown source …` | Use one of the names that the message lists, or [connect that place](../extending/research-source.md) |
| `The brief needs an answer from …` | Your team requires that source. Ask it again, or finish without it and say why |

A finished brief can start a [frame](frame.md) or a [plan](plan.md) with `--from <brief>`, today or in a month.

<!-- navigation: npm run docs writes it -->

---

[← Concepts](../concepts.md) · [All the pages](../pages.md) · [Frame a problem →](frame.md)
