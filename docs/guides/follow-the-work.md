<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Follow the work**

# Follow the work

> **In short.** Three commands answer the three questions that you ask when you come back: what needs you, what comes
> next and what happened. A fourth one shows it all in a page.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [See what needs you](#see-what-needs-you)
- [See what comes next](#see-what-comes-next)
- [See what happened](#see-what-happened)
- [See all of it in a page](#see-all-of-it-in-a-page)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

You left something half done yesterday, you have three changes at the same time, or you only want to know whether you
can close the computer.

Nothing. These commands only read what `wl` recorded, and none of them changes your work.

| You want to know | In a terminal | In a client |
| --- | --- | --- |
| What to do now | `wl next` | Ask for it. The model runs the same command |
| What needs you | `wl status` | The same |
| What happened | `wl log`, or `wl log <slug>` for one change | The same |
| All of it, in one page | `wl view` | `/wl-view` in Claude Code, `$wl-view` in Codex, `@wl-view` in OpenCode |

## See what needs you

```text
$ wl status
clear-dates       committed  commit 9f2c41b, ready for a pull request: wl pr clear-dates; 1 checked
                             by the person (for 14m)
unreadable-dates  done       ended with its decision to go ahead: The team of invoices plans it (for
                             1h 38m)
date-formats      answered   1 finding, 1 unknown, budget 30.0k, spend not readable (for 1h 59m)
```

What waits for your answer goes first. Each line has the command that goes on. `wl status --all` shows every project,
and `wl status <slug>` only one change.

A change goes through these states:

```mermaid
flowchart LR
  planning(planning):::think --> approved{{approved}}
  approved --> building(building):::make
  building -- no attempts left --> blocked{{blocked}}
  blocked --> building
  building --> committed[committed]:::make
  committed --> open[in review]:::ship
  open -- a correction --> building
  open --> released[released]:::ship
  released --> learned{{learned}}
  open -- not merged --> closed[closed]
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef think fill:#dbeafe,stroke:#1d4ed8,color:#0b1f4d
  classDef make fill:#ede9fe,stroke:#6d28d9,color:#2a1065
  classDef ship fill:#dcfce7,stroke:#15803d,color:#052e16
```

`wl drop` ends it from any of them before the merge, and the record keeps your reason.

## See what comes next

```text
$ wl next
clear-dates is approved and ready to build.
  /wl-build clear-dates
Follow it now.
```

Work in progress goes before new work, and the oldest first. `Follow it now.` means that nothing needs you until the
next decision, so the model goes on by itself. Work that another session started is shown apart.

## See what happened

```text
$ wl log clear-dates
clear-dates

2026-12-07
  10:03  Plan started: Show dates as day, month and year
  …
  10:17  Spec approved by the person
  10:31  Build started on feat/clear-dates
  …
  10:45  Check 1 passed
  …
  11:06  Committed 9f2c41b
  11:27  Pull request opened: https://github.com/example/dates/pull/1 · Seen on the code host
```

Without a slug, `wl log` tells what changed in all your work here since you last looked. `--since <date>` chooses
another start.

Each turn that `wl` ran alone says at its end which version of `wl` started it. A record from before that was kept says
that it is not known.

## See all of it in a page

`wl view` opens your browser with the work of all your projects. [See all your work in a page](view.md) goes through
each part of it.

## Situations that you will meet

**You do not remember the name of a change.** `wl status` has the open ones, and `wl status --all` those of every
project. In the page you can search.

**It says that nothing needs you, and you expected something.** Look at `wl log`. It may have ended, or it may be
waiting for the pipeline of your code host.

**Two sessions work at the same time.** Each one goes on with its own change. `wl next` shows apart the work that
another session started, so that nobody takes it by accident.

**You come back after a holiday.** `wl log --since 2026-12-01` tells what changed since that day, in order.

## Questions

**Do these commands cost anything?** No. No model takes part. They read files in your computer.

**Can my team see it?** Your records are only in your computer. The team sees the pull request, which has the evidence.
For somebody outside, [send a proof](proof.md).

| When it says | Do this |
| --- | --- |
| `No work is named ….` | Look for the name with `wl status --all` |
| `Not inside a git repository.` | `wl view` and `wl status --all` work anywhere. The rest need a project |

**Related:** [See all your work in a page](view.md) · [Know what happened while you were away](away.md) ·
[`wl status`](../reference/commands/status.md) · [`wl next`](../reference/commands/next.md) ·
[`wl log`](../reference/commands/log.md)

<!-- navigation: npm run docs writes it -->

---

[← Learn from a change](../steps/learn.md) · [All the pages](../pages.md) · [See all your work in a page →](view.md)
