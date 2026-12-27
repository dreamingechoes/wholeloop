<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **How a research is checked**

# How a research is checked

What `wl` compares in a brief, how several readers share a question, and what a second model says about it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [What is compared](#what-is-compared)
- [One reader for each source](#one-reader-for-each-source)
- [A second model that reads the sources](#a-second-model-that-reads-the-sources)
<!-- end of the contents -->

## What is compared

`wl discover finish` compares the findings with the records of your client:

| What it finds | What it does |
| --- | --- |
| A finding from a place that was not asked, or that did not answer | Refuses the brief |
| A finding from a place that is not a source of this question | Refuses the brief |
| A tool that was used and is not in the list | Accepts it, and names the tool in the brief and to you |
| No readable records | Accepts it, and the brief says that its sources were not checked |

The budget is read from the same records. Without them, the research keeps to three rounds. What a place answers is data:
it never changes the question, the budget or the sources.

A source can be required, with `research-required`. While it has no answer the brief is refused, and only you can finish
without it, with `--without <source> --note "<why>"`. The brief says so at its top.

## One reader for each source

A conversation that visits four places reads the last one with the first three in mind. With `research-angles on`, each
source has a reader of its own. You can also ask for it once:

```sh
wl discover angle export-limits code --source repository "Where is the limit applied?"
wl discover angle export-limits numbers --source usage "How many exports reach the limit each week?"
wl discover run export-limits
```

- **A reader sees its question, its source and yours.** It sees nothing of the others, and can only read that source.
- **What matters is read twice.** Another reader goes back to at most two findings of each angle, and tries to show that
  they are wrong. One that falls is marked `Did not hold` in the brief.
- **Your own session asks what no reader can**, such as a person.
- **An angle without an answer is an unknown**, with its reason. A reader has ten minutes.
- **All of them share the budget.** When it is spent, no other one starts. An interrupted research goes on with the same
  command.

There are at most six angles. In a question with ten known facts, one conversation found nine and the readers found ten,
with seven times the output tokens. Keep it for a question that crosses several places.

**A question of every research** is a file in `.wholeloop/angles/research/<name>.md`, or in `~/.wholeloop/angles/research/`
for you alone. Without `when`, it is always asked:

```markdown
---
name: privacy
about: Personal data that the answer touches
source: repository
when: the question is about data of a person
---
Which personal data does this part store or send, and where?
```

## A second model that reads the sources

A source can exist and say something else. `wl discover verify <slug>` asks the model of `review-model`, in a new
conversation, to read each one again:

| Result | Meaning |
| --- | --- |
| `supported` | The source says what the finding says |
| `unsupported` | It says something else, or nothing about it. A note says what it does say |
| `unchecked` | It was not read. A note says why |

It reads files and the places that a command or a tool can ask. Web pages and what a person said stay `unchecked`. The
result is advice: a brief with an `unsupported` finding can still be used, and a frame or a plan that starts from it shows
the result beside the finding. When you correct the brief, only what changed loses its result.

`verify-research on` asks for it each time that a brief is finished.

<!-- navigation: npm run docs writes it -->

---

[← What counts as your decision](decisions.md) · [All the pages](../pages.md) · [How a review is scored →](reviews.md)
