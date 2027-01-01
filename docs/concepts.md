<!-- trail: npm run docs writes it -->
[wholeloop](../README.md) › [Documentation](README.md) › **Concepts**

# Concepts

> **In short.** How a change goes through wholeloop, what never changes on the way, and the ten words that every other
> page uses. The same change goes through all of them.

<!-- contents: npm run docs writes them -->
## Table of contents

- [The loop](#the-loop)
- [Inside a step](#inside-a-step)
- [Ten words, and one change](#ten-words-and-one-change)
- [What never changes](#what-never-changes)
- [The rest of the words](#the-rest-of-the-words)
<!-- end of the contents -->

## The loop

```mermaid
flowchart LR
  research(Research):::think --> frame(Frame):::think
  frame --> plan(Plan):::think
  plan --> build(Build):::make
  build --> qa(Quality assurance):::make
  qa --> review(Review):::make
  review --> pr(Pull request):::ship
  pr --> release(Release):::ship
  release --> learn(Learn):::learn
  learn -- another idea --> plan
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef think fill:#dbeafe,stroke:#1d4ed8,color:#0b1f4d
  classDef make fill:#ede9fe,stroke:#6d28d9,color:#2a1065
  classDef ship fill:#dcfce7,stroke:#15803d,color:#052e16
  classDef learn fill:#fef3c7,stroke:#b45309,color:#451a03
```

You can enter at any [step](README.md#the-steps) and leave after any of them. Most changes start with a plan. `wl flow`
says who works in each one, and [quality assurance](steps/qa.md) is off until you ask for it. A large
idea is [divided](steps/slice.md) into several, each with its own way through.

## Inside a step

Every step works in the same way. A model does the work, `wl` checks it, and you decide when it matters:

```mermaid
flowchart LR
  before[(What the step before left)] --> work(A model works)
  work --> check[wl checks the result]
  check -- not yet --> work
  check -- good --> you{{You decide}}
  you -- change this --> work
  you -- yes --> record[(wl records it)]
  record --> after[The next step]
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
```

What the model says about its own work is never enough. `wl` runs the checks, reads the files and looks at the code host
by itself, and the next step starts from that record.

## Ten words, and one change

An application shows the dates of its invoices as `2026-12-07`, and some people read the day as the month. Ada wants to
correct it. These are the words that she meets, in the order in which she meets them.

### Client

The program where you talk to a model: Claude Code, Codex or OpenCode.

*Ada opens Claude Code in the folder of the application, as on any other day. wholeloop has no window of its own.*

### Skill

A short text that tells the model of your client how to do one step. Its name starts with `wl-`.

*She types `/wl-plan People read the dates of an invoice wrong`. The model reads that skill, and from it knows that it
has to ask before it writes.*

[All the skills](reference/skills.md)

### Spec

The plan of one change, in less than a page: what will be true, how it will be proven and what stays out. In these pages
we also call it *the plan*. The change gets a short name, which every command uses.

*The model asks two things, writes the spec and calls the change `clear-dates`.*

[Plan a change](steps/plan.md)

### Criterion

One thing that has to be true at the end, with the way to check it: a test, a command, the running application, a number
or a person.

*“The month has its name — checked by test `the month has its name`.” Ada reads three of them. Another one, “dates are
clear”, was refused, because nobody could say when it is done.*

[How a criterion is proven](reference/evidence.md)

### Decision

A moment in which the work waits, because the answer is of a person: approve the plan, accept the result, merge, give it
to more people, keep it.

*Ada says yes to the spec. `wl` writes down that it was Ada, when, and to which text.*

[What counts as your decision](reference/decisions.md)

### Check

A command of your project that ends well when a change is right, such as its tests. `wl` runs it, and not the model.

*The model writes the change in a folder of its own. The first time, a test fails: in New York, the invoice shows 6
December. It corrects it, and `wl` runs the checks again.*

[Checks](reference/checks.md)

### Evidence

What `wl` saw, on which files. A sentence of the model is not evidence, and neither is a test that also passes without
the change.

*The new tests pass with the change and fail on the old code. Then they prove something. One of the criteria has to be
looked at, so Ada opens three invoices.*

[How a criterion is proven](reference/evidence.md)

### Review

Somebody who did not write the change reads it, in another session, and says each problem with its line.

*It finds that an invoice without a date says “NaN undefined NaN”. Nobody had thought of it. It goes back to the build.*

[Review a change](steps/review.md)

### Record

Everything that happened, in order, in files of your computer. The next step reads it, also in another client or on
another day.

*Ada closes the laptop on Friday. On Monday she opens Codex and types `$wl-review clear-dates`. It knows the plan, the
evidence and what was decided.*

[Follow the work](guides/follow-the-work.md)

### Policy

What you let `wl` decide without you: which decisions, which files, how much and until which day. Without one, every
decision waits for you.

*After a month of small corrections that she always accepted, Ada writes a policy for them. `clear-dates` would still
wait for her, because it has something that a person has to look at.*

[Give a policy and try it first](guides/policy.md)

## What never changes

1. **Only what passed is committed.** A result belongs to the exact files that were checked. If one changes, it is
   checked again.
2. **A decision is of whoever took it.** `wl` never writes that you approved something when a policy or a model did.
3. **Your repository leads.** Its checks, branch names, templates, hooks and written rules go before any default.
4. **Nothing is lost.** Each step is recorded when it happens, also what failed and what you left.
5. **Nothing is sent anywhere.** The records are files on your machine. What a model reads goes to the service of that
   model, as in any session of your client.
6. **Preferences can change, and these guarantees cannot.** No setting, policy or model turns them off.

## The rest of the words

[The glossary](glossary.md) has all of them in alphabetical order, each with the page that explains it. You do not have
to learn it.

<!-- navigation: npm run docs writes it -->

---

[← Philosophy](philosophy.md) · [All the pages](pages.md) · [Glossary →](glossary.md)
