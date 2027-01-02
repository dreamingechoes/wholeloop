<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Know what a step costs**

# Know what a step costs

> **In short.** `wl` reads how much time and how many tokens each step used, from what your client writes. It also says
> what a step like this usually takes, before it starts.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [See what a change cost](#see-what-a-change-cost)
- [Know it before](#know-it-before)
- [Set a limit](#set-a-limit)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

You want to know whether the small model is worth it, why the plan of last week ran out, or whether you have time for a
build before lunch.

`wl` reads the records that your client keeps. `wl doctor <client>` says whether it can.

## See what a change cost

```text
$ wl cost clear-dates
Cost of clear-dates, from the client's session files:

Step    Time  Messages  Tools  Output  Input  Cache write  Cache read
plan   7m 0s         0      0    1.4k   9.0k            0           0
Steps  7m 0s         0      0    1.4k   9.0k            0           0
Models: local-model with its default model (plan) 1.4k output tokens in 1 turn.
Time is the client's working time, excluding pauses between the person's messages.
```

A step whose session cannot be read shows its time, and the rest as unknown with the reason. Money is left out, because
prices change and depend on your plan.

| You want | Command |
| --- | --- |
| All the work here, also what was dropped | `wl cost` |
| How the models did at each difficulty | `wl cost --by difficulty` |
| How the questions of the reviews did | `wl cost --by angle` |

## Know it before

Before a step starts, `wl` says what steps like it have cost here:

```text
Usually: 2 to 6 minutes and 4k to 11k output tokens (14 builds of normal difficulty with opencode example/large)
```

It compares the same step, client, model and difficulty, and needs five that ended. With fewer here, it looks at all
your repositories and says so. It is not a limit, and `wl cost <slug>` shows it afterwards next to what the step cost.

## Set a limit

`plan-budget` and `research-budget` say when a session has to stop exploring. A [policy](policy.md) has limits for each
run and for each day. See [the settings of budgets](../reference/settings/approvals.md).

The limits of a policy are not all alike. The grant, `wl policy show`, `wl cost` and the page of `wl view` say which one
is a wall, with these words:

| Word | It means | Which ones |
| --- | --- | --- |
| Held | `wl` prevents more | The tries, the lines, the runs and the time of each turn |
| Passed by at most | The largest excess is known | The tokens, with Claude Code |
| Looked at between answers | One answer can pass it, and nobody knows by how much | The tokens, with Codex and OpenCode |
| Looked at between turns | One turn can pass it, and nobody knows by how much | The tokens, with a client whose records `wl` cannot read |

A client writes down each answer while it works. When a turn has used its part, `wl` ends it, its work stays, and the run goes
on when there are more tokens. Readers that work at once share what is left. With clients of two kinds, you read the
weaker word.

- **The input and the cache have no limit**, because each service counts them in its own way. `wl cost <slug>` shows them.
- **The time is the one of the client.** What it started [ends with it](../reference/turns.md#when-it-ends-suddenly).
- **Money is a limit of the service.** Put it where your key or your plan is, before you leave anything alone.

## Situations that you will meet

**One change cost five times more than the others.** Look at its lines. Many attempts at the checks usually mean a plan
that was not clear. A long plan usually means an idea with several inside: [divide it](../steps/slice.md).

**It says unknown.** The records of that session are not there any more, or that client does not write that number. `wl`
says so, and does not guess.

**You want to spend less.** In this order: smaller changes, a smaller model for
[easy tasks](models.md#choose-the-model-by-how-difficult-the-task-is), fewer readers. Do not begin with the plan. Writing
it is cheap, and it saves the most expensive step. Its [review](../steps/plan.md) by several readers is not cheap.

## Questions

**Why does it not say euros?** Because they depend on your plan and on the day. The tokens are the same for everybody.

**Is what I write also counted?** The time is the time of the model. What you take to answer does not count.

| When it says | Do this |
| --- | --- |
| `Too little evidence, with fewer than …` | Nothing is wrong. Look again after some more |

**Related:** [Choose models](models.md) · [`wl cost`](../reference/commands/cost.md) ·
[Its limits](../reference/settings/approvals.md#how-much-each-step-can-do)

<!-- navigation: npm run docs writes it -->

---

[← Follow a launch](launch.md) · [All the pages](../pages.md) · [Learn from what repeats →](lessons.md)
