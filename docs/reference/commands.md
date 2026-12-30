<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **Commands**

# Commands

Every command has a page with its forms, its options and an example. `wl <command> --help` has the same in the terminal.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Get ready](#get-ready)
- [Follow the work](#follow-the-work)
- [Take a change to its pull request](#take-a-change-to-its-pull-request)
- [Reach a result with several changes](#reach-a-result-with-several-changes)
- [Release and learn](#release-and-learn)
- [Let it work alone](#let-it-work-alone)
- [Settings](#settings)
- [What all of them share](#what-all-of-them-share)
<!-- end of the contents -->

## Get ready

| Command | What it does |
| --- | --- |
| [`wl tour`](commands/tour.md) | See one invented change go from its idea to its result, in a minute |
| [`wl setup`](commands/setup.md) | Get this repository ready for its first change |
| [`wl doctor`](commands/doctor.md) | Check that wl, the skills and the store are ready |
| [`wl install`](commands/install.md) | Install the skills into a coding agent |
| [`wl uninstall`](commands/uninstall.md) | Remove the skills that wl install wrote |

## Follow the work

| Command | What it does |
| --- | --- |
| [`wl next`](commands/next.md) | Say what to do next in this repository, and the command for it |
| [`wl status`](commands/status.md) | Show where each piece of work is |
| [`wl view`](commands/view.md) | See all the work of every project in a page |
| [`wl log`](commands/log.md) | Tell what happened since you last looked, or the story of one item |
| [`wl open`](commands/open.md) | Show where a piece of work is, open it, or take its document out |
| [`wl cost`](commands/cost.md) | Report what each step of a run cost, from the client session files |

## Take a change to its pull request

| Command | What it does |
| --- | --- |
| [`wl discover`](commands/discover.md) | Research a question into a sourced brief, within a token budget |
| [`wl frame`](commands/frame.md) | Frame a problem, and record whether to go ahead, hold or drop it |
| [`wl plan`](commands/plan.md) | Start, check, review and approve a spec, or publish a PRD |
| [`wl build`](commands/build.md) | Start, finish or commit the build of an approved spec |
| [`wl check`](commands/check.md) | Run the repository's own checks and summarise failures |
| [`wl confirm`](commands/confirm.md) | Record a check the person made |
| [`wl qa`](commands/qa.md) | Check a change against each acceptance criterion |
| [`wl review`](commands/review.md) | Review a pull request or branch, and record what it finds |
| [`wl prepare`](commands/prepare.md) | Hand preparation to a repository skill and record its local draft |
| [`wl pr`](commands/pr.md) | Open or update a pull request, mark it ready, or read its feedback |
| [`wl done`](commands/done.md) | End work with its decision or its approved spec |
| [`wl drop`](commands/drop.md) | Drop work before its merge and show what it left |

## Reach a result with several changes

| Command | What it does |
| --- | --- |
| [`wl goal`](commands/goal.md) | Agree a result with its number, and see how far it is |

## Release and learn

| Command | What it does |
| --- | --- |
| [`wl release`](commands/release.md) | Record a merge, and write the release notes of the change |
| [`wl rollout`](commands/rollout.md) | Read flag exposure and prepare the next rollout step |
| [`wl learn`](commands/learn.md) | Check whether a released change succeeded, and record the decision |
| [`wl lessons`](commands/lessons.md) | Find recurring patterns across recorded runs, with their evidence |
| [`wl clean`](commands/clean.md) | Remove the worktree and branch of a finished build, or old folders |

## Let it work alone

| Command | What it does |
| --- | --- |
| [`wl policy`](commands/policy.md) | Grant, inspect or revoke a repository policy |
| [`wl run`](commands/run.md) | Advance a run under the repository’s policy |
| [`wl factory`](commands/factory.md) | Take queued items through the repository policy |
| [`wl answer`](commands/answer.md) | Answer a parked run, for the factory watch to resume it |
| [`wl maintain`](commands/maintain.md) | See the maintenance that routines propose, and start or dismiss it |
| [`wl signals`](commands/signals.md) | See what goes wrong in your product, and make tasks of it |

## Settings

| Command | What it does |
| --- | --- |
| [`wl config`](commands/config.md) | Declare the checks and set the preferences for this repository |
| [`wl flow`](commands/flow.md) | Show who works on a change and what sends it back |
| [`wl guides`](commands/guides.md) | Show the guides of each step and which model reads each one |
| [`wl rules`](commands/rules.md) | Show the repository's guidance, templates, ownership and skills |
| [`wl template`](commands/template.md) | Show the template that a spec, PRD, issue or pull request follows |
| [`wl repo`](commands/repo.md) | Link the recorded work of a repository again after moving it |

## What all of them share

| Option | What it does |
| --- | --- |
| `--help` | Shows the forms of the command, or the options of one form after its name |
| `--json` | Prints one object with a `schema`, for a script. [The contracts](contracts.md) say how it changes |
| `--in <project>` | Goes before the command, and says in which project it acts |
| `--seen <moment>` | Goes before the command. It does nothing when the work went on since then |

Every command ends with one of these codes. The page of each one says what 1 means there.

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

From a client, use [the skill of the step](skills.md): the model runs these commands for you.

<!-- navigation: npm run docs writes it -->

---

[← Rules and templates](../guides/rules-and-templates.md) · [All the pages](../pages.md) · [wl tour →](commands/tour.md)
