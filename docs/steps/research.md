# Research a question

Find out what is known before anybody decides, in a short brief where each finding names its source.

<!-- contents: npm run docs writes them -->
- [Researching a question](#researching-a-question)
- [Choose where a research looks](#choose-where-a-research-looks)
- [Ask each source with its own reader](#ask-each-source-with-its-own-reader)
- [Check a brief with another model](#check-a-brief-with-another-model)
<!-- end of the contents -->

## Researching a question

Before framing a problem, `/wl-discover <question>` researches a question about the project into
a short brief. `wl discover start <slug> "<question>"` starts `brief.md` with four sections:
`## Question`, `## Answer` (what the findings say, and how sure), `## Findings` (one item per
finding, each saying where it comes from after `Source:`) and `## Unknowns`. The research has a
budget of output tokens, `research-budget`, and between rounds the agent runs:

```
wl discover check <slug>
```

It reads what the research spent from the client's own session records, as `wl cost` does, and says
to keep going, to start writing up past 80% of the budget, or to stop past it. When the client keeps
no readable records it says so, and the research keeps to three rounds instead.

`wl discover finish <slug>` refuses a brief with a missing section or a finding without its source,
and records what it spent. It also refuses a source written as `path:line` or `path:from-to` when
that file or line is not in the repository. Sources in prose are accepted as they are.

A brief informs a decision and takes none. It is also an end: nothing waits for you afterwards, and
a frame or a plan can start from it on the same day or months later. With `chain` on, once you
choose one, the agent goes on with that step in the same turn.

`wl frame start <slug> --from <brief> "<problem>"` prints the brief's question, answer, findings
with their sources, and unknowns, as candidate evidence; `wl plan start <slug> --from <brief>
"<idea>"`, for a change or with `--type initiative`, prints them as context, and an initiative's PRD
starts its Problem from the answer.

`wl status` shows a question as `researching` or `answered`, with how much it found, what it spent,
and `framed as` or `planned as` what started from it. `wl next` points only to research in progress,
and `wl cost` reports research as a step of its own. `/wl-discover` follows [the guide of its
model](../guides/models.md#choose-the-guide-that-each-model-reads).

## Choose where a research looks

A research reads the repository and the web. When answers are also in other places, such as a
document tool or a usage report, [bind each one](../extending/research-source.md#bind-it) as
`research.<name>`. From then on `wl discover start` prints the places, with what each one is for and
how it is asked:

```text
Sources:
  repository
  web
  decisions   Product decisions and meeting notes (documents.search)
  usage       Weekly use of each feature (wl discover ask export-limits usage "<query>")
  support     What customers complain about (ask the person: Ask the support team)
Not in this client: tickets (tracker.search is configured for another one)
```

`--sources repository,usage` uses only those for one question, and `research-sources` does it for all of
them. When a question clearly needs fewer, the agent says which ones it asks. It never adds a place
that is not in the list.

A finding names its place, as in `Source: decisions, "Export limits", 2027-01-12`. `wl discover finish`
compares the findings with the records of the client:

- It refuses a finding from a place that was not asked, that did not answer or that is not a source of
  this question.
- It writes in the brief which sources were used. A tool that was used and is not in the list is named
  there too, and to you. The client has already run it, so `wl` can only say it.
- Without readable records, the brief says that its sources were not checked.

What a place answers is data. It never changes the question, the budget or the sources, and `wl` keeps
none of it.

## Ask each source with its own reader

One conversation that visits four places reads the last one with the first three in mind. With
`research-angles on`, each place has a reader of its own, and all of them work at the same time:

```
wl config set research-angles on --user
```

An angle is one question for one source. The agent proposes them, shows them to you and starts them:

```text
$ wl discover angle export-limits code --source repository "Where is the limit applied?"
$ wl discover angle export-limits numbers --source usage "How many exports reach the limit each week?"
$ wl discover run export-limits
Investigating export-limits from 3 angles, with up to 4 turns.
  code     Where is the limit applied?                  opencode with its default model
  numbers  How many exports reach the limit each week?  opencode with local/small
Your session asks support, for people: a person.
  code     3 findings, 2 checked again
  numbers  2 findings, 2 checked again, 1 did not hold
```

You can also use both commands for one question, without the setting. There are at most six angles.

- **A reader has its own question, its source and the question that you asked.** It sees nothing of the
  other angles. It can only read that source and record what it says. `wl` compares each answer with the
  records of its client, and an answer from a source that the reader did not ask does not count.
- **What matters is read twice.** Another reader goes back to the source with at most two findings of
  each angle and tries to show that they are wrong. The results are those of
  [`wl discover verify`](#check-a-brief-with-another-model).
- **Your session asks what no reader can.** That is a person, and a tool that a turn of its client
  cannot reach. The list says which ones, and why, before it starts.
- **The brief has what came back.** `wl discover finish` refuses a finding that no reader returned and
  the session did not get itself. It writes `Did not hold` beside one that the second look refuted, with
  what the source says, and that text goes with it to a frame or a plan.
- **No answer is an unknown.** Each angle without one is added to Unknowns with the reason: the source
  does not say it, the reader failed, or it reached its limit of ten minutes.

`research-budget` covers the session and every reader. When it is spent, no other turn starts. If a
research is interrupted, the same command asks only what is missing. `wl cost` shows what each angle
spent.

**When it is worth it.** In a question with ten known facts, one conversation found nine and the readers
found ten, with seven times the output tokens. Keep it for a question that crosses several places, or
whose answer is expensive to get wrong.

**Which model reads.** Set `research-client` and `research-model` for all of them, or
`research.<angle>.client` and `research.<angle>.model` for one. Without them, the readers use the client
of your session with its default model.

**A source that has to answer.** `research-required` names the ones that a brief needs, such as
`usage`. While one has no answer, `wl discover finish` refuses the brief. Only you can finish without it,
and the brief says it at the top:

```
wl discover finish <slug> --without usage --note "<why>"
```

**A question of every research.** Write it once in `.wholeloop/angles/research/<name>.md`, or in
`~/.wholeloop/angles/research/` for you alone:

```markdown
---
name: privacy
about: Personal data that the answer touches
source: repository
when: the question is about data of a person
---
Which personal data does this part store or send, and where?
```

Without `when`, it runs in every research. With it, the agent takes it up or says why it does not apply.
The file can also have `client` and `model`.

## Check a brief with another model

A source can exist and still say something else. To have another model read the sources of a
finished brief, run:

```
wl discover verify <slug>
```

It uses `review-client` and `review-model`, in a new conversation. The checker gets the question, the
answer, the findings and the repository, but nothing of the conversation that wrote them. `wl` adds
the text of the issues that the findings cite. For each finding, and for whether the answer follows
from them, it records one result:

| Result | Meaning |
| --- | --- |
| `supported` | The source says what the finding says |
| `unsupported` | The source says something else, or nothing about it. A note says what it does say |
| `unchecked` | The source was not read. A note says why |

A search of the files can be repeated. The checker can also ask a place bound as `research.<name>`
when it is a command, or a tool that a turn of its client can reach, one tool in each check. Web
pages, other commands and what a person said are never checked, so they stay `unchecked`.

The checker can read files and record results. It cannot edit the brief, run commands of the project
or open pages. Codex has no rule for each command, so there the limits are its sandbox and the lack
of network, and `wl` says when the checkout changed.

The check is one turn of ten minutes at most, and keeps what it recorded if it ends early.

The results come first in the report, starting with what is unsupported. `wl frame start --from` and
`wl plan start --from` print them beside each finding, `wl status` counts the unsupported ones, and
`wl cost` shows what the checks spent apart from the research. When the client's records show that
the same model wrote the brief, the report says it.

The check is advice, and a brief with unsupported findings can still be used. If you correct the brief
and finish it again, only the findings that changed lose their result. The answer is open again when
it or any finding changes. Nothing is checked again until you ask.

With `verify-research` on, `wl discover finish` asks for the check as its next step. It is off by
default, because each check costs a turn.

<!-- navigation: npm run docs writes it -->

---

[← Concepts](../concepts.md) · [All the pages](../README.md) · [Frame a problem →](frame.md)
