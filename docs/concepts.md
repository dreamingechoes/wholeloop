<!-- trail: npm run docs writes it -->
[wholeloop](../README.md) › [Documentation](README.md) › **Concepts**

# Concepts

How a change goes through wholeloop, what never changes on the way, and what each word means in these pages.

<!-- contents: npm run docs writes them -->
## Table of contents

- [The loop](#the-loop)
- [Inside a step](#inside-a-step)
- [What never changes](#what-never-changes)
- [Glossary](#glossary)
<!-- end of the contents -->

## The loop

```mermaid
flowchart LR
  research(Research):::think --> frame(Frame):::think
  frame --> plan(Plan):::think
  plan --> build(Build):::make
  build --> review(Review):::make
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

You can enter at any [step](README.md#the-steps) and leave after any of them. Most changes start with a plan.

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

What the model says about its own work is never enough. `wl` runs the checks, reads the files and looks at the code host by
itself, and the next step starts from that record. A [policy](guides/policy.md) can take some of the decisions for you.

## What never changes

1. **Only what passed is committed.** A result belongs to the exact files that were checked. If one changes, it is checked
   again.
2. **A decision is of whoever took it.** `wl` never writes that you approved something when a policy or a model did.
3. **Your repository leads.** Its checks, branch names, templates, hooks and written rules go before any default.
4. **Nothing is lost.** Each step is recorded when it happens, also what failed and what you left.
5. **Nothing is sent anywhere.** The records are files on your machine. What a model reads goes to the service of that model,
   as in any session of your client.
6. **Preferences can change, and these guarantees cannot.** No setting, policy or model turns them off.

## Glossary

The words that these pages use all the time come first, and the rest are in the tables below.

### Target repository

The Git project where the change is made.

### Client

The program where you talk to a model, such as Claude Code, Codex or OpenCode.

### Skill

A short document that tells the model of a client how to do one step with `wl`. Its name starts with `wl-`.

### Session

One conversation in a client. When `wl` can read its records, it knows what you answered and what it cost.

### Slug

A short name for a piece of work, such as `clear-dates`. Commands use it, and so do its folder and its branch.

### Spec

The document of a change: its goal, its criteria and what stays out. You approve it before anything is built.

### Acceptance criterion

Something that has to be true at the end, with the way to check it: a test, a command, the running app or a person.

### Check

A command of the repository that proves a change when it ends with 0, such as its tests.

### Worktree

Another folder with the same repository, where a change is built while yours stays as it is.

### Store

The folder where `wl` keeps its records and your settings. `wl doctor` prints where it is, and only `wl` writes there.

### Policy

What you let `wl` decide without you in one repository, with its limits and the day it ends.

### Headless turn

One piece of work that `wl` gives to a model with nobody there. It has a limit of time and of tokens.

### Permission rule

What lets a client run plain `wl` commands without asking you each time.

### Evidence label

Where a value comes from: observed, declared by a person, or prepared by a skill of the repository.

### Work and its parts

| Word | What it means |
| --- | --- |
| Step | Each of the eight parts of the loop |
| Run | The record of one piece of work, from its start to its end |
| Brief | What a research leaves: an answer, its findings and what nobody knows |
| Problem | What a frame leaves: what is wrong, for whom, and whether it is worth solving |
| Initiative | Work that takes several changes, with one result |
| PRD | The document of an initiative |
| Slice | Each change of an initiative |
| Scope | A part of an initiative that is released and measured by itself |
| Goal | A number that several changes try to reach |
| Attempt | One time that the checks of a build ran, or one change that tries to reach a goal |
| Lesson | Something that went wrong in several changes |

### Reviews and evidence

| Word | What it means |
| --- | --- |
| Angle | One question that a reviewer answers |
| Finding | A problem that a reviewer placed in a line |
| Reserved check | A check that whoever builds the change does not see |
| Proof | A page with what was done and how it is proven, for somebody else |
| Tree | The fingerprint that Git gives to a set of files. It is how `wl` knows that they are the same |

### After the merge

| Word | What it means |
| --- | --- |
| Success check | How to know, after the release, that the change worked |
| Metric | A number with a place to read it |
| Guardrail | A number that must not get worse |
| Baseline | The number before the change |
| Flag | The switch that decides who sees a change |
| Rollout | The steps in which more people get it |
| Checkpoint | A day after the release to look at the numbers, as in `D+7` |

### Your tools

| Word | What it means |
| --- | --- |
| Code host | Where the pull requests are: GitHub or GitLab |
| Integration point | A named place where `wl` needs something of yours, such as `metric.signups` or `tasks.queue` |
| Channel | How it gets it: a command, a tool of your client, a skill of the repository or a person |
| Binding | The choice of a channel for a point |
| Recipe | Bindings that are ready for a common tool |

### With nobody there

| Word | What it means |
| --- | --- |
| Queue | The place where the factory finds its tasks |
| Factory | The part of `wl` that takes tasks and works on them |
| Watch | A factory that repeats its pass until you stop it |
| Parked | It waits for you, and does not hold back the rest |
| Signal | An error, an alert or a complaint that can become a task |
| Routine | A command that proposes maintenance |

<!-- navigation: npm run docs writes it -->

---

[← Philosophy](philosophy.md) · [All the pages](pages.md) · [Research a question →](steps/research.md)
