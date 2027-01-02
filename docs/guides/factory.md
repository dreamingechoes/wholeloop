<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Keep the factory running**

# Keep the factory running

> **In short.** The factory takes tasks one after another, builds them within your policy and goes on after a restart.
> What needs you waits for you, and does not stop the rest.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Make one pass](#make-one-pass)
- [Keep it watching](#keep-it-watching)
- [Have your system keep it](#have-your-system-keep-it)
- [Let it correct its drafts](#let-it-correct-its-drafts)
- [Collect the work in one branch](#collect-the-work-in-one-branch)
- [When it takes nothing new](#when-it-takes-nothing-new)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

There is always work waiting that you never start: the small corrections of the tracker, the errors of production, the
old dependencies.

**Start with one pass** and read what it did. Only then leave it running.

You need:

- [Walls for its turns](isolation.md#require-walls-that-hold), or to say in the policy that it goes without them.
- A [policy](policy.md), and [somewhere to take tasks from](queue.md).
- A limit of money where your key or your plan is. `wl` counts tokens, and only the service knows what they cost.
- [A way to tell you](away.md#hear-from-it-without-looking). Without it, you have to look.

## Make one pass

```text
$ wl factory
…
- 31 Invoices show the month as a number: draft (40s, 11200 output tokens).
…
  Why now: place 1 in the queue
  Pull request: https://github.com/example/dates/pull/1 (no checks)
…
Not now:
  32  Show the time of a payment: of kind feature, which is not a kind of work, and the policy
      covers fix
…
Total: 40s, 11200 output tokens.
…
```

One task is now a draft, and the other says why it waits. If the model had needed to ask something, `wl status` would
show the question. That task waits for you and does not hold back the rest. This is what a pass does:

```mermaid
flowchart TB
  back[Go on with what you answered] --> pulls[Look at the open pull requests]:::ship
  pulls --> base[Check that the base passes]
  base -- it fails --> wait[Take nothing new]
  base -- it passes --> take[Take the next task]
  take --> work(Plan, build and review):::make
  work -- needs you --> park{{It waits for you}}
  work -- passed --> draft[(A draft)]
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef make fill:#ede9fe,stroke:#6d28d9,color:#2a1065
  classDef ship fill:#dcfce7,stroke:#15803d,color:#052e16
```

[What the factory does](../reference/factory.md) has each step of it.

## Keep it watching

```sh
wl factory --watch
```

It makes a pass every five minutes, with one task at a time, until the policy ends. `wl config set factory-parallel 2`
allows two.

`Ctrl-C` and `wl factory stop` end it when the active work finishes. It also ends when the limits of the day are spent.
With `--stay` it waits for the next day instead, and so does the service.

## Have your system keep it

A terminal closes and a machine restarts. The service is the same watch, started by your system:

```sh
wl factory service install
wl factory service install --apply
```

The first line only shows what the second one writes.

| You want to | Command |
| --- | --- |
| See whether it works, with which version, and why it waits | `wl factory service status` |
| Pause it, also after a restart | `wl factory stop` |
| End everything now | `wl factory stop --now` |
| Go on | `wl factory start` |
| Take it away | `wl factory service remove --apply` |

It is a launch agent on macOS and a user unit on Linux, one for each repository. Installing it gives no permission:
without a policy it takes no work. It starts at once, so run `wl factory stop` first when you want it to wait. It starts
again after an error, and gives up after `factory-restarts` in a row.

### When you update wl

The service starts the `wl` that installed it, by its complete path, also when another one comes first in your `PATH`.
When you update that `wl`, the turn in progress ends with the version that started it. The next one begins with the new
version, in the same task. `wl factory service status` shows both. If you take that `wl` away, the service says it there
and waits for you to install it again.

It does not run while a laptop sleeps. If you move the repository, remove the service first and install it again after.

Anything that keeps a program alive can do the same with `wl factory --watch --stay`, for example a container. A
scheduler can run `wl factory`, which ends by itself.

## Let it correct its drafts

At each pass, before new work, it reads the pull requests that it made. When a check failed, or somebody with write
access asked for a change in a line, it makes one correction on the same branch. It never runs a failed check again, and
leaves a question to you.

That correction is one more attempt, so give it room with `--attempts`. The
[whole list](../reference/factory.md#what-an-open-pull-request-gets) is in the reference.

## Collect the work in one branch

With `--until integrated --integration next`, each change that passed its review goes to the branch `next`, and the next
task starts from there. One pull request brings all of it to you. The default branch does not change.

## When it takes nothing new

One task that fails is parked, and the next one is taken. When the problem is not of the task, the factory waits and
goes on by itself when it ends:

```text
Nothing new since 2026-12-01T02:10:00.000Z: npm test fails on main. It goes on when main changes, and looks again at 2026-12-01T03:10:00.000Z.
```

The same happens when a client has no sign-in, when an account reached its limit or when the queue does not answer.
`factory-fallback codex,opencode:<model>` names the clients to use meanwhile. [All the
causes](../reference/factory.md#what-makes-it-wait) are in the reference.

## Situations that you will meet

**You come back and there is nothing.** `wl factory report` says why. Usually there was no task that the policy covers,
the checks failed on the main branch or the limits of the day were spent. `wl factory next` shows what it would take
now, and what it would not.

**It spent the day on one hard task.** Put `--runs` and `--tokens` in the policy, so that a day has room for others. Or
leave the hard ones out, with a label of their own in the tracker.

**The laptop goes to sleep, and the factory too.** It goes on when the machine wakes up. For a whole night, leave the
computer on, or use one that always is.

**You need the machine for something else.** `wl factory stop` lets the active work finish and takes nothing new.
`wl factory start` goes on.

**You need it now, or a task does something that you did not expect.** `wl factory stop --now` ends the turns, the
readers, the checks and their containers of this repository, in ten seconds at most, and says what it ended. No folder
changes, and what was already done outside stays, such as a pull request.

Nothing starts again until `wl factory start`, and then each task goes on from its last recorded step. When something
cannot be ended, `wl` names it and says how to look at it.

## Questions

**Does it need a server?** No. It is the same `wl`, on your computer, with your clients. Nothing is sent to us.

**Can it work on several projects?** One factory for each one. `wl factory service install --apply` in each repository
leaves them all running.

**Can two people have it for the same repository?** Yes, but both can take the same task. Have each one read a queue of
their own, with its own label.

| When it says | Do this |
| --- | --- |
| `There is no policy for this repository.` | [Give one](policy.md) |
| `A factory watch already has this repository’s queue.` | One is enough. Follow it with `wl status` |
| `The factory watch started at … is stale: its process … is gone.` | Start it again. It takes the place of the old one |
| `It failed … times in a row and takes no more work.` | Read the last error with `wl factory service status`, then `wl factory start` |
| `The wl that it starts is gone: …` | Install the service again with the `wl` that you want: `wl factory service install --apply` |
| `wl did not answer from your login shell, which is where the service starts it.` | Run the command that the message shows, to see what your shell lacks |

**Related:** [A first night of the factory](../stories/first-night.md) ·
[What the factory does](../reference/factory.md) · [`wl factory`](../reference/commands/factory.md)

<!-- navigation: npm run docs writes it -->

---

[← Let a policy release](release-alone.md) · [All the pages](../pages.md) · [Turn what goes wrong into tasks →](signals.md)
