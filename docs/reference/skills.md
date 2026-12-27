<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **Skills**

# Skills

What you type in a client, what the model does with it and what is there at the end.

A skill tells the model of your client how to do one step with `wl`. [`wl install <client>`](commands/install.md)
puts them there. The words after the name are optional: without them, the skill asks.

| Skill | Step | Claude Code | Codex | OpenCode |
| --- | --- | --- | --- | --- |
| [wl-setup](#wl-setup) | Get a repository ready | `/wl-setup` | `$wl-setup` | `@wl-setup` |
| [wl-discover](#wl-discover) | Research | `/wl-discover` | `$wl-discover` | `@wl-discover` |
| [wl-frame](#wl-frame) | Frame | `/wl-frame` | `$wl-frame` | `@wl-frame` |
| [wl-plan](#wl-plan) | Plan | `/wl-plan` | `$wl-plan` | `@wl-plan` |
| [wl-build](#wl-build) | Build | `/wl-build` | `$wl-build` | `@wl-build` |
| [wl-review](#wl-review) | Review | `/wl-review` | `$wl-review` | `@wl-review` |
| [wl-rollout](#wl-rollout) | Release | `/wl-rollout` | `$wl-rollout` | `@wl-rollout` |
| [wl-learn](#wl-learn) | Learn | `/wl-learn` | `$wl-learn` | `@wl-learn` |
| [wl-goal](#wl-goal) | Several changes | `/wl-goal` | `$wl-goal` | `@wl-goal` |
| [wl-view](#wl-view) | Any time | `/wl-view` | `$wl-view` | `@wl-view` |

The model runs `wl` for you, one command at a time. It cannot approve, merge or decide in your name: when a step needs
you, it asks and waits. In a terminal without a client, [the commands](commands.md) do the same.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl-setup](#wl-setup)
- [wl-discover](#wl-discover)
- [wl-frame](#wl-frame)
- [wl-plan](#wl-plan)
- [wl-build](#wl-build)
- [wl-review](#wl-review)
- [wl-rollout](#wl-rollout)
- [wl-learn](#wl-learn)
- [wl-goal](#wl-goal)
- [wl-view](#wl-view)
<!-- end of the contents -->

## wl-setup

| | |
| --- | --- |
| It takes | Nothing. |
| It does | Asks what the repository does not say, such as how much `wl` decides alone, and proves that a build can work here. |
| It leaves | The settings that you accepted, and nothing else. |

More: [Get started](../getting-started.md).

## wl-discover

```text
/wl-discover Which date formats do we use?
```

| | |
| --- | --- |
| It takes | A question, in your words. |
| It does | Looks in the repository, its history and the places that you connected, within a budget of tokens. |
| It leaves | A brief of one page: what is known, where each fact comes from and what nobody knows. |

More: [Research a question](../steps/research.md).

## wl-frame

```text
/wl-frame People do not understand our dates
```

| | |
| --- | --- |
| It takes | A problem, or the name of a brief. |
| It does | Writes what is wrong, for whom and how to know that it is solved. Then it asks you. |
| It leaves | The problem with your decision: go ahead, hold or drop. |

More: [Frame a problem](../steps/frame.md).

## wl-plan

```text
/wl-plan Show dates as day, month and year
```

| | |
| --- | --- |
| It takes | An idea, an issue as `#14`, or a framed problem. |
| It does | Reads the code, asks what the idea leaves open and writes a short spec. |
| It leaves | A spec with criteria that can be checked, for you to approve. |

More: [Plan a change](../steps/plan.md).

## wl-build

```text
/wl-build clear-dates
```

| | |
| --- | --- |
| It takes | The name of an approved change. |
| It does | Writes the change on its own branch, and corrects it until the checks and the criteria pass. |
| It leaves | A commit with exactly the files that passed. |

More: [Build a change](../steps/build.md).

## wl-review

```text
/wl-review 14
```

| | |
| --- | --- |
| It takes | A change, a pull request by its number or address, or a branch. |
| It does | Reads it as somebody who did not write it, and notes only problems with their line. |
| It leaves | The review. You decide whether it is published. |

More: [Review a change](../steps/review.md).

## wl-rollout

```text
/wl-rollout clear-dates
```

| | |
| --- | --- |
| It takes | A merged change, a pull request or a commit. |
| It does | Reads who sees the change, prepares the next step and drafts the messages. |
| It leaves | The evidence of each step. You move the flag. |

More: [Release a change](../steps/release.md).

## wl-learn

```text
/wl-learn clear-dates
```

| | |
| --- | --- |
| It takes | A released change. Without a name, it shows what repeats in all of them. |
| It does | Runs the success checks and shows what they say, next to what was expected. |
| It leaves | Your decision: keep it, try again or remove it. |

More: [Learn from a change](../steps/learn.md).

## wl-goal

```text
/wl-goal A search answers in less than 200 ms
```

| | |
| --- | --- |
| It takes | A result, or the name of a goal. |
| It does | Agrees with you a number that `wl` can read, and plans the next attempt. |
| It leaves | A goal that only a reading can end. |

More: [Work towards a goal](../guides/goals.md).

## wl-view

| | |
| --- | --- |
| It takes | Nothing, or the name of a piece of work. |
| It does | Opens a page with all your work, what needs you first. |
| It leaves | Nothing. It only shows. |

More: [Follow the work](../guides/follow-the-work.md).

<!-- navigation: npm run docs writes it -->

---

[← wl repo](commands/repo.md) · [All the pages](../pages.md) · [Settings →](settings.md)
