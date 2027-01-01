<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Settings](../settings.md) › **Settings of the factory**

# Settings of the factory

Which task goes first, what happens when something fails and what you hear about it.

**Who** says who can set each one. *This repository* is the team, or you in one repository. *Anyone* adds you in
all of yours, with `--user`. *Only you* is about you, and no repository can decide it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [The queue](#the-queue)
- [The factory](#the-factory)
- [Merge and release](#merge-and-release)
- [Signals](#signals)
- [What you hear](#what-you-hear)
- [Examples](#examples)
<!-- end of the contents -->

## The queue

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `queue-order` | [Which task goes first](../../guides/queue.md#see-what-it-would-take) | `source`, or some of `priority`, `position` and `oldest`, with commas | `source` | Anyone |
| `queue-priorities` | The names of the priorities in your tracker, the highest first | Names with commas, as in `P0,P1,P2` | `urgent,high,normal,low` | Anyone |
| `queue-incomplete` | What happens with [a task without criteria](../../guides/answer.md#say-what-a-task-without-criteria-needs) | `skip`, `ask` or `propose` | `ask` | Anyone |
| `queue-states` | What your board calls [each state of a task](../../guides/queue.md#move-the-cards-of-your-board) | Pairs with commas, as in `taken=In progress,review=In review`, or `none` | `none` | Anyone |
| `queue-assigned` | Whether the factory takes a task that somebody has assigned | `skip` or `take` | `skip` | Anyone |
| `queue-authors` | Whose tasks the factory starts by itself. Every layer counts, so a personal value only makes it stricter | `writers`, `anyone` or names of accounts, with commas | `writers` | Anyone |
| `queue-signals` | When the corrections of [signals](../../guides/signals.md#let-the-factory-correct-them) go, next to the queue | `after`, `before` or `urgent` | `after` | Anyone |
| `queue-goals` (*experimental*) | When the attempts at [a goal](../../guides/goals.md#let-the-factory-make-the-attempts) go, next to the queue | `after` or `before` | `after` | Anyone |

## The factory

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `factory-interval` | The minutes between two looks at the queue | From more than 0 to 1440, as in `10` | `5` | Anyone |
| `factory-parallel` | How many tasks at the same time, never more than the runs of the policy | A whole number, as in `2` | `1` | Anyone |
| `factory-restarts` | How many times in a row [the service](../../guides/factory.md#have-your-system-keep-it) starts again after an error | A whole number, as in `3` | `5` | Anyone |
| `factory-pause-after` | How many tasks in a row can stop for the same cause before [the factory asks you](../factory.md#what-makes-it-wait) | From `2`, or `off` | `3` | Anyone |
| `factory-fallback` | The clients of new tasks while yours cannot work, in order | As in `codex,opencode:provider/model` | Unset | Anyone |

## Merge and release

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `merge-method` (*experimental*) | How [a policy merges](../factory.md#what-a-merge-needs). `detect` uses the usual way of the code host | `detect`, `squash`, `merge` or `rebase` | `detect` | Anyone |
| `merge-wait` (*experimental*) | The minutes that the pipeline of the default branch can take after a merge, before you are told | A whole number, as in `30` | `60` | Anyone |
| `merge-watch` (*experimental*) | The minutes that `wl` still looks at those checks after they passed, because a host can list another one later | A whole number, as in `30`, or `0` | `60` | Anyone |
| `expose-wait` (*experimental*) | The hours that each step of a rollout lasts at least with [a policy](../../guides/release-alone.md#give-people-the-change). A grant keeps the value that you saw | A whole number, as in `48` | `24` | Anyone |
| `expose-interval` (*experimental*) | The minutes between two readings of that rollout | A whole number, as in `30` | `15` | Anyone |

## Signals

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `signals-action` | What happens with [a signal that deserves a task](../../guides/signals.md#choose-what-happens-next) | `list`, `propose` or `create` | `list` | Anyone |
| `signals-details` | Whether its task has the details, which can be private | `on` or `off` | `off` | Anyone |
| `signals-interval` | The minutes between two readings of a source | A whole number, as in `30` | `15` | Anyone |

Each source has its own rules, and `<source>` is its name:

| Setting | What it decides | Takes |
| --- | --- | --- |
| `signals.<source>.when` | What deserves a task | A rule, as in `people >= 5 or count >= 50`, or `none` |
| `signals.<source>.ignore` | What never does | A rule, or `none` |
| `signals.<source>.urgent` | What goes before the queue, with `queue-signals urgent` | A rule, or `none` |
| `signals.<source>.per-day` | How many tasks in a day at most, 3 without it | A whole number, as in `5` |

## What you hear

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `notify-about` | [What reaches you](../../guides/away.md#hear-from-it-without-looking) | Some of `parked`, `policy`, `paused`, `goal`, `review`, `empty` and `summary`, with commas, or `none` | `parked,policy,paused,goal` | Anyone |
| `notify-before` | How many hours before its end you hear that a policy ends | A whole number, as in `48` | `24` | Anyone |
| `notify-quiet` | The hours in which nothing is sent, in the time of this machine | As in `22:00-08:00`, or `none` | `none` | Anyone |
| `notify-summary` | How often the summary comes | `day` or `week` | `day` | Anyone |

## Examples

### You want more done each night

```sh
wl config set factory-parallel 2 --user
wl config set factory-interval 10 --user
```

Two tasks go on at the same time, each one in its folder, and it looks for new ones every ten minutes. The limits of
your policy are the same, so they are reached sooner.

### You want silence at night, and a summary in the morning

```sh
wl config set notify-quiet 22:00-08:00 --user
wl config set notify-about parked,paused,summary --user
```

At eight you get one message with what is finished and what waits for you. Nothing is sent before, also when something
stops.

### Your tracker has its own names for what is urgent

```sh
wl config set queue-priorities P0,P1,P2
wl config set queue-order priority,oldest
```

`wl factory next` shows the P0 first, and the oldest first inside each one. Before, it took them in the order of the
tracker.

### Your tasks rarely say how to check them

```sh
wl config set queue-incomplete propose
```

A task without criteria is no longer left for you. The model proposes them, and your [policy](../../guides/answer.md#say-what-a-task-without-criteria-needs)
says whether that is enough to go on.

<!-- navigation: npm run docs writes it -->

---

[← Settings of the models](models.md) · [All the pages](../../pages.md) · [Settings of places and appearance →](places.md)
