<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **What the factory does**

# What the factory does

What `wl factory` looks at in each pass, what a merge needs, and what makes it wait.

[Keep the factory running](../guides/factory.md) says how to use it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [The order of a pass](#the-order-of-a-pass)
- [What an open pull request gets](#what-an-open-pull-request-gets)
- [When it reads a task again](#when-it-reads-a-task-again)
- [What a merge needs](#what-a-merge-needs)
- [After a merge](#after-a-merge)
- [What makes it wait](#what-makes-it-wait)
- [The last look](#the-last-look)
<!-- end of the contents -->

## The order of a pass

1. Recover what was interrupted, and go on with the runs that you answered.
2. Read the open pull requests that it made: correct, mark ready or merge.
3. Look at the rollouts and the results that a policy covers.
4. Take new work: the queue, then goals, then maintenance. `queue-goals` and `queue-signals` change their place.

It takes at most the runs of a day and of `factory-parallel`, and nothing new while something [makes it
wait](#what-makes-it-wait).

## What an open pull request gets

| What the code host says | What the pass does |
| --- | --- |
| A check is still running | Nothing. The next pass reads it again |
| All passed, and nothing was asked | What the policy allows: marks it ready, or merges it |
| A check failed, or somebody asked for a change in a line of a file | One follow-up on the same branch |
| A check was cancelled, or failed without any output | Leaves it to you |
| The same check also fails on the base | Leaves it to you, because the change did not break it |
| The same check fails with the same output after a follow-up | Leaves it to you |
| A comment asks something, or names no line of a file | Leaves it to you |
| It is merged or closed | Nothing. `wl release <slug>` records it |
| It cannot be read | Says so, and tries again |

A follow-up is an attempt of the same build and needs the `result` point. The checks that count are the ones that the
repository requires, or all of them when it requires none. Only the comment of an account that can write to the repository
starts one.

## When it reads a task again

`wl` reads the task before it opens or updates the draft, before it marks it ready and at the moment of the merge:

| What it finds | What it does |
| --- | --- |
| It is open and asks for the same | Goes on |
| It was closed, or its link is now of another project | Stops and tells you |
| Somebody has it who did not have it before | Stops and names that person, unless `queue-assigned` is `take` |
| Its criteria, or how it is measured, changed | Stops and shows the difference |
| Who opened it no longer counts | Stops and says who it is |
| Another part of its text changed | Goes on, and the pull request has a note |
| It cannot be read | Opens the draft with a note, and neither marks it ready nor merges it |

A card that left the queue is not a closed task. [`tasks.item`](../extending/tracker.md#read-one-task-again) reads one
wherever it is. Without that command, nothing is known of a task that left the queue, so it is not merged.

## What a merge needs

A pass merges at most one pull request, the oldest first:

| What it asks | When it is not there |
| --- | --- |
| The checks that count passed on the reviewed commit, and at least one exists | Waits, corrects or leaves it to you |
| The list of checks is complete: the host says which ones it requires, or the list is the same in two passes | Waits |
| The branch has the last default branch | Brings it in, checks again, and reviews again if the change is not the same |
| The review reached its minimum on those files, with nothing open | It is yours |
| Its task is open and [asks for the same](#when-it-reads-a-task-again) | It is yours, with what changed |
| It does not alter its own checks, or you allowed it | It is yours |
| The host lets it merge: approvals, owners, rules, no conflict | It is yours, with the rule that is missing |
| The day has a merge left | Goes on the next day, in UTC |

`wl` never asks for the merge of an administrator and never changes a protection. With a merge queue or a merge train, the
change takes its place there.

## After a merge

Nothing else is merged until the pipeline of the default branch ends:

| What it says | What the factory does |
| --- | --- |
| It passes, or there is none | Goes on |
| It has not ended after `merge-wait` minutes | Tells you, and goes on waiting |
| It fails, and the commit before had passed | Takes nothing new, opens a draft that takes the change back, and tells you |
| It fails, and the commit before had not passed | Takes nothing new and tells you |

For `merge-watch` minutes more, a check that arrives late and fails is treated in the same way. With `--revert` in the
grant, the policy also merges the draft that goes back.

## What makes it wait

One task that cannot go on is parked, and the next one is taken. When the problem is not of the task, nothing new is taken:

| What happens | It goes on |
| --- | --- |
| The checks fail on the base | When the base changes. It looks again after an hour |
| A client has no sign-in that works | When it works again, or at once with a client of `factory-fallback` |
| A client reached the limit of its account | At the time that the client gives, or after longer and longer pauses |
| The queue, the host or the service of a client does not answer | When it answers. It tries after 1, 2, 4 minutes and so on, up to an hour |
| `factory-pause-after` tasks in a row stop for the same cause | When you answer one, or with `wl factory start` |
| The default branch fails after a merge | When it passes, or with `wl factory start` |

Answers, follow-ups and what is already open go on when they can. `wl` never repairs the base by itself.

## The last look

Just before everything that others see, such as a merge, a step of a flag, a card or a comment, `wl` reads the policy and
the state of the factory again. When one no longer allows it, nothing is done.

What is going to be done is written down first. After an interruption, `wl` looks at what is there before it asks again, so
that nothing is done twice.

After it, [it looks at the effect](../guides/away.md#see-that-each-action-had-its-effect).

<!-- navigation: npm run docs writes it -->

---

[← What a turn may do](turns.md) · [All the pages](../pages.md) · [Files →](files.md)
