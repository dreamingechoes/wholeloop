<!-- trail: npm run docs writes it -->
[wholeloop](../README.md) › [Documentation](README.md) › **Glossary**

# Glossary

> **In short.** Every word that these pages use with a meaning of their own, in alphabetical order, with the page that
> explains it. [Concepts](concepts.md) has the ten that you need, with an example.

<!-- contents: npm run docs writes them -->
## Table of contents

- [A to C](#a-to-c)
- [D to F](#d-to-f)
- [G to P](#g-to-p)
- [Q to S](#q-to-s)
- [T to Z](#t-to-z)
<!-- end of the contents -->

## A to C

| Word | What it means | Where it is explained |
| --- | --- | --- |
| **Acceptance criterion** | Another name of a [criterion](concepts.md#criterion) | [Plan a change](steps/plan.md) |
| **Angle** | One question that a reviewer answers, such as whether a change is safe | [Review from several angles](guides/angles.md) |
| **Attempt** | One time that the checks of a build ran, or one change that tries to reach a goal | [Build a change](steps/build.md) |
| **Base** | The state of the default branch from which a change starts | [How a criterion is proven](reference/evidence.md) |
| **Baseline** | The number before the change | [How a result is measured](reference/measures.md) |
| **Binding** | The choice of who answers for something of yours: a command, a tool, a skill or a person | [Connect the tools of a project](extending/project-tools.md) |
| **Brief** | What a research leaves: an answer, its findings and what nobody knows | [Research a question](steps/research.md) |
| **Budget** | The tokens that a step can write before it has to stop | [Its settings](reference/settings/approvals.md#how-much-each-step-can-do) |
| **Channel** | How a binding gets its answer: `command`, `tool`, `repository-skill` or `person` | [Connect the tools of a project](extending/project-tools.md) |
| **Check** | A command of your project that proves a change when it ends well | [Concepts](concepts.md#check) |
| **Checkpoint** | A day after the release to look at the numbers, as in `D+7` | [Learn from a change](steps/learn.md) |
| **Client** | The program where you talk to a model | [Concepts](concepts.md#client) |
| **Code host** | Where the pull requests are: GitHub or GitLab | [Open a pull request](steps/pull-request.md) |
| **Convention** | A file that says how a kind of project is checked | [Write a convention](extending/convention.md) |
| **Criterion** | One thing that has to be true at the end, with the way to check it | [Concepts](concepts.md#criterion) |

## D to F

| Word | What it means | Where it is explained |
| --- | --- | --- |
| **Decision** | A moment in which the work waits for the answer of a person | [Concepts](concepts.md#decision) |
| **Evidence** | What `wl` saw, on which files | [Concepts](concepts.md#evidence) |
| **Evidence label** | Where a value comes from: *observed* by a program, *declared* by a person or *prepared* by a skill of the repository | [How a result is measured](reference/measures.md) |
| **Factory** | `wl` when it takes tasks one after another and works on them | [Keep the factory running](guides/factory.md) |
| **Finding** | A problem that a reviewer placed in a line, or a fact that a research placed in a source | [Review a change](steps/review.md) |
| **Flag** | The switch that decides who sees a change | [Release a change](steps/release.md) |

## G to P

| Word | What it means | Where it is explained |
| --- | --- | --- |
| **Goal** | A number that several changes try to reach | [Work towards a goal](guides/goals.md) |
| **Guardrail** | A number that must not get worse | [How a result is measured](reference/measures.md) |
| **Guide** | A text that tells a model how to do a step well | [Write a guide](extending/guide.md) |
| **Harness** | Everything around a model that makes its work reliable | [Philosophy](philosophy.md) |
| **Initiative** | A large idea that takes several changes and has one result | [Split a large idea](steps/slice.md) |
| **Integration point** | The name of something that `wl` needs from outside, such as `metric.signups` or `tasks.queue` | [Connect the tools of a project](extending/project-tools.md) |
| **Lesson** | Something that went wrong in several changes | [Learn from what repeats](guides/lessons.md) |
| **Metric** | A number with a place to read it | [Connect metrics and flags](extending/metrics-and-flags.md) |
| **Parked** | It waits for you, and does not hold back the rest | [Answer what it asks](guides/answer.md) |
| **Pass** | One look of the factory at everything that it can do now | [What the factory does](reference/factory.md) |
| **Permission rule** | What lets a client run `wl` without asking you each time | [Getting started](getting-started.md#get-a-repository-ready) |
| **Policy** | What you let `wl` decide without you, with its limits | [Concepts](concepts.md#policy) |
| **PRD** | The document of an initiative | [Split a large idea](steps/slice.md) |
| **Problem** | What a frame leaves: what is wrong, for whom and whether it is worth solving | [Frame a problem](steps/frame.md) |
| **Proof** | A page with what was done and how it is proven, for somebody else | [Send the proof of a change](guides/proof.md) |

## Q to S

| Word | What it means | Where it is explained |
| --- | --- | --- |
| **Queue** | The place where the factory finds its tasks | [Take tasks from a tracker](guides/queue.md) |
| **Recipe** | Bindings that are ready for a common tool | [Write a recipe](extending/recipe.md) |
| **Record** | Everything that happened, in order, in files of your computer | [Concepts](concepts.md#record) |
| **Reserved check** | A check that whoever builds the change does not see | [Checks that the builder does not see](guides/reserved-checks.md) |
| **Review** | The reading of a change by somebody who did not write it | [Concepts](concepts.md#review) |
| **Rollout** | The steps in which more people get a change | [Release a change](steps/release.md) |
| **Routine** | A command that proposes maintenance | [Let routines propose maintenance](guides/maintenance.md) |
| **Run** | The record of one piece of work, from its start to its end. Also what `wl run` does | [Run one change from a terminal](guides/run-alone.md) |
| **Scope** | A part of an initiative that is released and measured by itself | [Split a large idea](steps/slice.md#release-it-in-parts) |
| **Session** | One conversation in a client. When `wl` can read its records, it knows what you answered and what it cost | [What counts as your decision](reference/decisions.md) |
| **Signal** | An error, an alert or a complaint that can become a task | [Turn what goes wrong into tasks](guides/signals.md) |
| **Skill** | A text that tells the model of your client how to do one step | [Concepts](concepts.md#skill) |
| **Slice** | Each change of an initiative | [Split a large idea](steps/slice.md) |
| **Slug** | The short name of a piece of work, such as `clear-dates`. Its folder and its branch have it too | [Plan a change](steps/plan.md) |
| **Spec** | The plan of one change | [Concepts](concepts.md#spec) |
| **Step** | Each part of the loop, such as *plan* or *build* | [The steps](README.md#the-steps) |
| **Store** | The folder where `wl` keeps its records and your settings. Only `wl` writes there | [Files](reference/files.md) |
| **Success** | How to know, after the release, that the change worked | [Learn from a change](steps/learn.md) |

## T to Z

| Word | What it means | Where it is explained |
| --- | --- | --- |
| **Tree** | The fingerprint that Git gives to a set of files. It is how `wl` knows that they are the same | [How a criterion is proven](reference/evidence.md) |
| **Turn** | One piece of work that `wl` gives to a model without a conversation, with a limit of time and of tokens | [What a turn may do](reference/turns.md) |
| **Watch** | A factory that makes one pass after another until you stop it | [Keep the factory running](guides/factory.md) |
| **Worktree** | Another folder with the same repository, where a change is built while yours stays as it is | [Build a change](steps/build.md) |

<!-- navigation: npm run docs writes it -->

---

[← Concepts](concepts.md) · [All the pages](pages.md) · [Your first change →](stories/first-change.md)
