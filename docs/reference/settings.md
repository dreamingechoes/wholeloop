<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **Settings**

# Settings

What can be changed, who it applies to and what happens without it.

Every setting has a value from the start, so a repository changes only what it needs.
[`wl setup`](../getting-started.md#get-a-repository-ready) proposes the few that it usually does.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Find a setting](#find-a-setting)
- [Change a setting](#change-a-setting)
- [Who a setting applies to](#who-a-setting-applies-to)
- [What is not a setting](#what-is-not-a-setting)
<!-- end of the contents -->

## Find a setting

| What you want to change | Page |
| --- | --- |
| What stops for you, and how much each step can spend | [Approvals and budgets](settings/approvals.md) |
| Where a research looks, the templates, and when a goal ends | [Research, plans and goals](settings/plans.md) |
| How a build is prepared and how its tests are read | [Checks](settings/checks.md) |
| Who looks at a plan and at a build, and how good it has to be | [Reviews](settings/reviews.md) |
| Which client and model do each part | [Models](settings/models.md) |
| The queue, the factory, the merges, the signals and what you hear | [Factory](settings/factory.md) |
| Where the work lives, how a branch is called and how `wl` looks | [Places and appearance](settings/places.md) |

`wl config show` starts with what was changed and which file changes it. `wl config show --all` lists them all.

## Change a setting

```sh
wl config set limit 5
wl config set limit 5 --shared
wl config set run-review on --user
```

The first one is for you in this repository, the second one for everyone, and the third one for you in every repository.

A name with a mistake changes nothing, and `wl` says which one you meant. A value that does not fit says what the
setting takes.

## Who a setting applies to

When two of them say something different, the first one of this table wins:

| Command | Who gets it |
| --- | --- |
| `wl config set <key> <value> --shared` | Everyone, once you commit `.wholeloop/config.json` |
| `wl config set <key> <value>` | You, in this repository |
| `wl config set <key> <value> --user` | You, in every repository |

When the repository already has `.wholeloop/config.json`, the form without an option writes there too, so the
settings of a team stay together. To keep as yours a file that nobody committed, run `wl config personal`.

**The strictest counts for some of them.** Nobody can take away what a repository asks for with `policy-person`,
`policy-rehearsal`, `queue-authors` or a minimum of a review.

## What is not a setting

These are always so, and no file changes them:

- A commit has exactly the files that passed the checks.
- The base is checked before a build starts.
- The commit hooks of the repository run.
- Every step is recorded.

<!-- navigation: npm run docs writes it -->

---

[← wl-view](skills/wl-view.md) · [All the pages](../pages.md) · [Settings of approvals and budgets →](settings/approvals.md)
