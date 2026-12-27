<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Stop, drop or clean up**

# Stop, drop or clean up

> **In short.** You can leave any piece of work at any step. Say that it is enough, or that you do not want it, and `wl`
> keeps the reason and removes what is left.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [End it here](#end-it-here)
- [Abandon it](#abandon-it)
- [Clean up a build](#clean-up-a-build)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

A research gave you the answer and nothing has to be built. An idea is not so good any more. A build left a folder that
you do not need.

Nothing. Choose what you want to do:

| You want to | Command |
| --- | --- |
| End it here, because this step was all you needed | `wl done <slug> --note "<why>"` |
| Abandon it | `wl drop <slug> "<why>"` |
| Remove the folder and the branch of a build | `wl clean <slug>` |
| Take the document somewhere else | `wl open <slug> --to <file>` |

## End it here

```text
$ wl done unreadable-dates --note "The team of invoices plans it"
Done: unreadable-dates ends with its decision to go ahead.
Next: nothing. /wl-plan --from unreadable-dates <idea> opens it again.
```

A brief ends by itself. A problem that you decided to solve, or an approved spec, waits until you say this.

## Abandon it

```text
$ wl drop other-languages "The new calendar solves it"
Dropped other-languages. Reason: The new calendar solves it
```

It also prints the commands for what is left, such as a draft or a remote branch. The record and its checks stay. For a
change that is merged already, [decide to remove it](../steps/learn.md) instead.

## Clean up a build

```text
$ wl clean clear-dates
Removed worktree ~/.wholeloop/projects/dates-5b0e7c91d2/worktrees/clear-dates.
Deleted local branch feat/clear-dates.
```

It stops when the folder has files that nobody committed, and names them. `--discard` removes them too. A branch with
commits that are not merged stays, and so does the remote one.

## Situations that you will meet

**You want to stop, but not to lose it.** Do nothing. Work that waits costs nothing, and `wl next` goes on where it was.
Drop it only when you do not want to see it any more.

**You dropped it, and you were wrong.** The record is still there: `wl log <slug>` shows it. Start again with another
name, and take the text of the old plan from its folder.

**The pull request was closed without a merge.** `wl` notices it. `wl clean <slug>` removes the folder and the branch.

**The disk is full.** `wl clean` lists the folders that nobody needs. Each build has one, with its packages.

## Questions

**Does it delete my work?** Not without saying so. `wl clean` stops when there is a file that nobody committed.

**Can I delete the record too?** `wl` keeps it on purpose, because the next plan learns from it. It is a folder in your
computer, and [Files](../reference/files.md) says where.

| When it says | Do this |
| --- | --- |
| `… was dropped.` | You tried to go on with it. Plan it again with another name |
| `No … named … here.` | Look for the name with `wl status` |

**Related:** [Follow the work](follow-the-work.md) · [`wl done`](../reference/commands/done.md) ·
[`wl drop`](../reference/commands/drop.md) · [`wl clean`](../reference/commands/clean.md)

<!-- navigation: npm run docs writes it -->

---

[← Learn from what repeats](lessons.md) · [All the pages](../pages.md) · [Give a policy and try it first →](policy.md)
