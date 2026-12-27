<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Research a question**

# Research a question

> **In short.** You ask something about your project. The model looks for the answer in the places that you allow, and
> writes one page where each fact says where it comes from. Nothing waits for your approval.

**Define:** **Research** · [Frame](frame.md) · [Plan](plan.md) · [Slice](slice.md) &nbsp;→&nbsp; [Build](build.md) &nbsp;→&nbsp; [Release](release.md) &nbsp;→&nbsp; [Learn](learn.md)

<!-- contents: npm run docs writes them -->
## Table of contents

- [Why this step exists](#why-this-step-exists)
- [Do it](#do-it)
- [What it leaves](#what-it-leaves)
- [Situations that you will meet](#situations-that-you-will-meet)
- [From a terminal](#from-a-terminal)
- [Make it yours](#make-it-yours)
- [Questions](#questions)
<!-- end of the contents -->

## Why this step exists

When you ask a model how something works, it answers with the same confidence whether it read the code or guessed. Three
weeks later nobody remembers which one it was, and a plan stands on it.

Here a fact without a source is not accepted, and what nobody knows is written down as unknown. The page stays after the
conversation ends, so you can start from it today or in a month.

**Use it** when the next decision depends on something that nobody has written: how it works today, how many people use
it, why it was made like that. **Do not use it** when you already know what to change: [plan it](plan.md), because a
plan reads the code that it needs.

## Do it

### 1. Ask

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-discover <your question>` | `$wl-discover <your question>` | `@wl-discover <your question>` |

Ask one thing, and say what you need it for when that changes where to look:

```text
/wl-discover Which date formats do we use? We want to show all of them in the same way.
```

### 2. Say where to look, if it asks

It asks at most three things, and only when your answer would send it to another place:

| It can ask | Why it matters |
| --- | --- |
| Do you mean the invoices, or also the emails? | They are in different folders, or in different repositories |
| Is there somebody who reads the numbers? | It may not have access to them, and can leave that question ready for that person |

### 3. Wait

It looks in rounds: a part of the code, an issue, a page of the web. After each one, `wl` reads what it has spent. When
the budget is nearly gone, it stops and writes what it has. What it could not look at becomes an unknown.

### 4. Read the answer

This is what Claude Code answered in a real session. We cut some lines, and a model does not say it twice in the same
way:

> **The code sets no date format of its own.** `dates.js:2` returns the day of an invoice exactly as it receives it, so
> the output is in whatever format the caller passes.
>
> **Still unknown:**
> - **What real callers pass:** the only caller in the repository is the test.
> - **What invoices should show:** I found no stated rule in the project files. You may know of one elsewhere.
>
> The research spent 1.6k of its 30.0k output token budget. A frame or a plan can start from it, now or later.

And this is OpenCode, with another question: *how do we write amounts, and is it the same everywhere?* We translated it:

> **Yes, in this repository amounts are written in one place.** They are kept as whole cents, and only `money()` in
> `src/money.js:2` turns them into text, as in `12.50 €`. A search in the whole repository found no other way.
>
> **Unknowns:**
> - Did it ever have another way? I could not look at the history.
> - Does the code of the emails really call `money()`? It is not in this repository. Only the README says so.
> - Is another currency needed? Only you can answer that.

Read **the unknowns** first. They say how far you can trust the rest.

### 5. Do something with it, or nothing

| You say | What happens |
| --- | --- |
| *Thanks* | Nothing. The page is kept, and `wl open <name>` shows it again |
| *Plan it* | A [plan](plan.md) starts from these facts, with their sources |
| *Is it worth solving?* | A [problem](frame.md) starts from them, and you decide |

## What it leaves

A page, `brief.md`, with four parts:

- **Question:** what you asked, and why it matters now.
- **Answer:** a few sentences, and how sure they are.
- **Findings:** one fact in each line, with its source.
- **Unknowns:** what is still not known, and what would find it out.

The source of a finding is something that you can open: a file with its line, an issue, a page, the output of a command
or the person who said it.

```markdown
- Invoices write the day as it is stored. Source: dates.js, line 2.
```

`wl` looks for each source before it accepts the page. It proves that the place exists. Whether it says that is for you
to judge, or for
[another model that reads the sources again](../reference/research.md#a-second-model-that-reads-the-sources).

## Situations that you will meet

**The answer is not in the repository.** Connect the other place, such as your analytics or your documents:
[Connect a research source](../extending/research-source.md). A person can be a source too. The research then waits for
what that person answers.

**The question is large.** Turn on `research-angles`, and each source gets
[a reader of its own](../reference/research.md#one-reader-for-each-source). They all work at the same time, and cost
more.

**It says something that you know to be wrong.** Say it, and where you know it from. It corrects the page before it
ends. If you find out later, ask the question again with another name.

**It found nothing.** That is an answer too. A page full of unknowns tells you whom to ask before you build.

## From a terminal

The skill does all of this for you. You need it to write the page by hand, or in a script:

```text
$ wl discover start date-formats "Which date formats do we use?"
Brief: ~/.wholeloop/projects/dates-5b0e7c91d2/work/date-formats/brief.md
Sections: Question, Answer, Findings, Unknowns
…
Budget: 30.0k output tokens (research-budget)
…
```

Write the page in that file. Then finish it, and `wl` looks at each source:

```text
$ wl discover finish date-formats
Brief finished: ~/.wholeloop/projects/dates-5b0e7c91d2/work/date-formats/brief.md (1 finding, 1
unknown; budget 30.0k, spend not readable)
…
```

The spend cannot be read here because nobody used a client.
[All the options of `wl discover`](../reference/commands/discover.md).

## Make it yours

| You want | Do this |
| --- | --- |
| To look only in some places, this time | `--sources repository,web` |
| A shorter or a longer research | `wl config set research-budget 60000`, in output tokens |
| One reader for each source | `wl config set research-angles on` |
| Another model that reads the sources again | `wl config set verify-research on` |
| Its own model | [Choose who does each step](../reference/settings/models.md) |

[All the settings of a research](../reference/settings/plans.md).

## Questions

**Can it change my code?** It should not: it writes only its page. If a file of yours changed, look at `git diff` and
tell us.

**Is it the same as asking the client directly?** For something that you will forget tomorrow, ask directly. The
difference is the page: it has sources, it says what is not known, and another conversation can start from it.

**How do I start a plan from it?** Name it: `/wl-plan --from date-formats Show the dates in the same way`.

| When it says | Do this |
| --- | --- |
| `The brief cannot be finished yet:` | The list says which part or which source is missing. Complete it and finish it again |
| `… is still being researched.` | You started a problem or a plan from it too early. Finish it first |
| `Unknown source …` | Use one of the names that it lists, or [connect that place](../extending/research-source.md) |
| `The brief needs an answer from …` | Your team requires that source. Ask it again, or finish without it and say why |

<!-- navigation: npm run docs writes it -->

---

[← A first night of the factory](../stories/first-night.md) · [All the pages](../pages.md) · [Frame a problem →](frame.md)
