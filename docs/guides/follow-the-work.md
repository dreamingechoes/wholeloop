<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Follow the work**

# Follow the work

You will know at any moment what needs you, what happened and what comes next.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [See what needs you](#see-what-needs-you)
- [See what comes next](#see-what-comes-next)
- [See what happened](#see-what-happened)
- [See all of it in a page](#see-all-of-it-in-a-page)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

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

What waits for your answer goes first. Each line has the command that goes on. `wl status --all` shows every project.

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

Work in progress goes before new work, and the oldest first. `Follow it now.` means that nothing needs you until the next
decision, so the model goes on by itself. Work that another session started is shown apart.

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

Without a slug, `wl log` tells what changed in all your work here since you last looked. `--since <date>` chooses another
start.

## See all of it in a page

```text
$ wl view --no-open
Nothing needs you. Read at 12:30.
Page: file://~/.local/share/wholeloop/view/index.html
```

`wl view` opens that page in your browser. It is a file on your machine that sends nothing:

![A recording of wl view with invented projects: what needs the person, a question of one change, the results of the released ones and what the factory did](../images/view.svg)

- **Work** has every piece of work, what needs you first, with its criteria, its evidence, its story and its cost.
- **Results** has the number of each change before and after its release, and how far each [goal](goals.md) is.
- **Factory** has what it did in the last day, what stopped and how much of its limits is used.

![The results with invented changes: two helped, one did not and one is not known yet, each with its number before and after. Below them, a goal with three attempts](../images/view-results.png)

![The factory with invented work: how much of its limits is used, its turns during the night and the task that stopped](../images/view-factory.png)

## What can go wrong

| Message | What to do |
| --- | --- |
| `No work is named ….` | Look for the name with `wl status --all` |
| `Not inside a git repository.` | `wl view` and `wl status --all` work anywhere. The rest need a project |

## Next

- [Know what a step costs](costs.md)
- [Know what happened while you were away](away.md)

<!-- navigation: npm run docs writes it -->

---

[← Learn from a change](../steps/learn.md) · [All the pages](../pages.md) · [Split an initiative →](initiatives.md)
