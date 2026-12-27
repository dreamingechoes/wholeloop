<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Keep the factory running**

# Keep the factory running

You will have work taken, built and corrected all the time, also after a restart, and you will hear only when it needs you.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Make one pass](#make-one-pass)
- [Keep it watching](#keep-it-watching)
- [Have your system keep it](#have-your-system-keep-it)
- [Let it correct its drafts](#let-it-correct-its-drafts)
- [Collect the work in one branch](#collect-the-work-in-one-branch)
- [When it takes nothing new](#when-it-takes-nothing-new)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

- A [policy](policy.md), and [somewhere to take tasks from](queue.md).
- [A way to tell you](away.md#hear-from-it-without-looking). Without it, you have to look.

## Make one pass

```text
$ wl factory
…
- 31 Invoices show the month as a number: none (40s, 640 output tokens).
  …
  Why now: place 1 in the queue
  The plan turn ended without the required recorded progress. Next:
  wl run invoices-show-month-as-number --reply "<answer>"
Not now:
  32  Show the time of a payment: of kind feature, which is not a kind of work, and the policy
      covers fix
Total: 40s, 640 output tokens.
…
```

That model stopped to ask something, and `wl status` shows the question. The task waits for you and does not hold back the
rest. This is what a pass does:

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

It makes a pass every five minutes, with one task at a time, until the policy ends. `wl config set factory-parallel 2` allows
two.

`Ctrl-C` and `wl factory stop` end it when the active work finishes. It also ends when the limits of the day are spent. With
`--stay` it waits for the next day instead, and so does the service.

## Have your system keep it

A terminal closes and a machine restarts. The service is the same watch, started by your system:

```sh
wl factory service install
wl factory service install --apply
```

The first line only shows what the second one writes.

| You want to | Command |
| --- | --- |
| See whether it works, and why it waits | `wl factory service status` |
| Pause it, also after a restart | `wl factory stop` |
| Go on | `wl factory start` |
| Take it away | `wl factory service remove --apply` |

It is a launch agent on macOS and a user unit on Linux, one for each repository. Installing it gives no permission: without
a policy it takes no work. It starts at once, so run `wl factory stop` first when you want it to wait. It starts again after an error, and gives up after `factory-restarts` in a row.

It does not run while a laptop sleeps. If you move the repository, remove the service first and install it again after.

Anything that keeps a program alive can do the same with `wl factory --watch --stay`, for example a container. A scheduler
can run `wl factory`, which ends by itself.

## Let it correct its drafts

At each pass, before new work, it reads the pull requests that it made. When a check failed, or somebody with write access
asked for a change in a line, it makes one correction on the same branch. It never runs a failed check again, and leaves a
question to you.

That correction is one more attempt, so give it room with `--attempts`. The [whole list](../reference/factory.md#what-an-open-pull-request-gets)
is in the reference.

## Collect the work in one branch

With `--until integrated --integration next`, each change that passed its review goes to the branch `next`, and the next
task starts from there. One pull request brings all of it to you. The default branch does not change.

## When it takes nothing new

One task that fails is parked, and the next one is taken. When the problem is not of the task, the factory waits and goes on
by itself when it ends:

```text
Nothing new since 2026-12-01T02:10:00.000Z: npm test fails on main. It goes on when main changes, and looks again at 2026-12-01T03:10:00.000Z.
```

The same happens when a client has no sign-in, when an account reached its limit or when the queue does not answer.
`factory-fallback codex,opencode:<model>` names the clients to use meanwhile. [All the
causes](../reference/factory.md#what-makes-it-wait) are in the reference.

## What can go wrong

| Message | What to do |
| --- | --- |
| `There is no policy for this repository.` | [Give one](policy.md) |
| `A factory watch already has this repository’s queue.` | One is enough. Follow it with `wl status` |
| `The factory watch started at … is stale: its process … is gone.` | Start it again. It takes the place of the old one |
| `It failed … times in a row and takes no more work.` | Read the last error with `wl factory service status`, then `wl factory start` |
| `wl did not answer from your login shell, which is where the service starts it.` | Run the command that the message shows, to see what your shell lacks |

## Next

- [Know what happened while you were away](away.md)
- [Turn what goes wrong into tasks](signals.md)

<!-- navigation: npm run docs writes it -->

---

[← Release with nobody there](release-alone.md) · [All the pages](../pages.md) · [Turn what goes wrong into tasks →](signals.md)
