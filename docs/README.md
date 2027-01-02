<!-- trail: npm run docs writes it -->
[wholeloop](../README.md) › **Documentation**

# Documentation

wholeloop is the flow around your coding model: research, plan, build, quality assurance, review and pull request, and then the
release and its result. These pages show how it works, in your client and in a terminal.

<!-- contents: npm run docs writes them -->
## Table of contents

- [New here?](#new-here)
- [The steps](#the-steps)
- [Do more with it](#do-more-with-it)
- [Look something up](#look-something-up)
- [Make it fit](#make-it-fit)
<!-- end of the contents -->

## New here?

Read these three in order:

1. [**Getting started**](getting-started.md): install it, get a project ready and make a first change.
2. [**Philosophy**](philosophy.md): why there is a harness, and what we believe.
3. [**Concepts**](concepts.md): how a change goes through it, and the ten words that you need.

Or begin with a story, and follow it from the start to the end:

| Story | What you see |
| --- | --- |
| [Your first change](stories/first-change.md) | From an empty terminal to a pull request, in the three clients |
| [A change through the full flow](stories/full-flow.md) | Every phase, who works in it, and a criterion that comes back |
| [A large idea](stories/large-idea.md) | From a problem to three small changes, and one result |
| [A first night of the factory](stories/first-night.md) | The tasks, the policy, the night and the morning |

## The steps

What you do with a change, from the idea to its result. Each one works by itself:

| Part | Step | Skill | What it leaves |
| --- | --- | --- | --- |
| **Define** | [Research a question](steps/research.md) | `wl-discover` | A brief where each finding names its source |
| | [Frame a problem](steps/frame.md) | `wl-frame` | A problem, and whether it is worth solving |
| | [Plan a change](steps/plan.md) | `wl-plan` | An approved spec, with criteria that can be checked |
| | [Split a large idea](steps/slice.md) | `wl-plan` | Small changes with one result |
| **Build** | [Build a change](steps/build.md) | `wl-build` | A commit with exactly the files that passed |
| | [Check acceptance criteria](steps/qa.md) | `wl-qa` | Whether it does what was asked, with a case for each failure |
| | [Review a change](steps/review.md) | `wl-review` | Problems with their place, or none |
| | [Open a pull request](steps/pull-request.md) | `wl-build` | A draft with the evidence of each criterion |
| **Release** | [Release a change](steps/release.md) | `wl-rollout` | Release notes, and the people who have the change |
| **Learn** | [Learn from a change](steps/learn.md) | `wl-learn` | What the change did, and whether it stays |

The names are the same in every client. For example, `wl-plan` is `/wl-plan` in Claude Code, `$wl-plan` in Codex and `@wl-plan`
in OpenCode (*experimental*).

## Do more with it

| I want to… | Start here |
| --- | --- |
| See all my work in one page | [See all your work in a page](guides/view.md) |
| Reach a number with several changes | [Work towards a goal](guides/goals.md) |
| Hand over one change, and come back later | [Run one change from a terminal](guides/run-alone.md) |
| Say what may be decided without me | [Give a policy and try it first](guides/policy.md) |
| Give it the tasks of my tracker | [Take tasks from a tracker](guides/queue.md) |
| Have several readers look at a change | [Review from several angles](guides/angles.md) |
| Choose who works in each phase | [Choose models](guides/models.md) |
| Know why it stopped | [Answer what it asks](guides/answer.md) |

[All the guides](pages.md#guides) has the rest.

## Look something up

| Where | What it has |
| --- | --- |
| [Commands](reference/commands.md) | A page for each one, with its options and an example |
| [Skills](reference/skills.md) | What you can ask your client for |
| [Settings](reference/settings.md) | Everything that you can change |
| [Glossary](glossary.md) | What each word means |
| [Changelog](../CHANGELOG.md) | What changes for you in each version |
| [All the reference](pages.md#reference) | Evidence, decisions, formats, files and JSON |

## Make it fit

| Where | What it has |
| --- | --- |
| [Write a recipe](extending/recipe.md) | How to connect a tool that your team uses |
| [All the ways to extend it](pages.md#extending) | Another client, another code host, a reviewer of your own |
| [Contribute](../CONTRIBUTING.md) | From a clone to a pull request |
| [Code of conduct](../CODE_OF_CONDUCT.md) | How we treat each other |
| [Security policy](../SECURITY.md) | How to report a problem in private, and what we promise |

You do not find something? [All the pages](pages.md) has every one, in order.
