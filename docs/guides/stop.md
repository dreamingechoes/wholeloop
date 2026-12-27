<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Stop, drop or clean up**

# Stop, drop or clean up

You will end a piece of work at any step, with its reason written down and nothing left behind.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [End it here](#end-it-here)
- [Abandon it](#abandon-it)
- [Clean up a build](#clean-up-a-build)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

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

## What can go wrong

| Message | What to do |
| --- | --- |
| `… was dropped.` | You tried to go on with it. Plan it again with another name |
| `No … named … here.` | Look for the name with `wl status` |

## Next

- [Follow the work](follow-the-work.md)

<!-- navigation: npm run docs writes it -->

---

[← Learn from what repeats](lessons.md) · [All the pages](../pages.md) · [Give a policy and try it first →](policy.md)
