<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Know what a step costs**

# Know what a step costs

You will see the time and the tokens of each step, and what the next one usually takes.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [See what a change cost](#see-what-a-change-cost)
- [Know it before](#know-it-before)
- [Set a limit](#set-a-limit)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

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

It compares the same step, client, model and difficulty, and needs five that ended. With fewer here, it looks at all your
repositories and says so. It is not a limit, and `wl cost <slug>` shows it afterwards next to what the step cost.

## Set a limit

`plan-budget` and `research-budget` say when a session has to stop exploring. A [policy](policy.md) has limits for each run
and for each day that nothing goes over. See [the settings of budgets](../reference/settings/approvals.md).

## What can go wrong

| Message | What to do |
| --- | --- |
| `Too little evidence, with fewer than …` | Nothing is wrong. Look again after some more |

## Next

- [Choose models](models.md), with what these numbers say

<!-- navigation: npm run docs writes it -->

---

[← Follow a launch](launch.md) · [All the pages](../pages.md) · [Learn from what repeats →](lessons.md)
