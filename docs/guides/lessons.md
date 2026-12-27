<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Learn from what repeats**

# Learn from what repeats

You will find what goes wrong again and again, and have it written where the next change reads it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Find what repeats](#find-what-repeats)
- [Write it down](#write-it-down)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

Some builds in this repository. A pattern needs at least two.

## Find what repeats

```text
$ wl lessons
No pattern recurs in at least 2 of the 1 builds in this repository yet.
Looked for, in 1 builds and 0 decisions after release: checks failing first, criteria failing first,
builds fixing their own check, criteria wl could not verify, builds out of attempts or followed up,
a failing base, changes sent back after release.
```

In a client, use the skill of [Learn](../steps/learn.md) without a name. When there is one, it comes with its evidence, a
suggestion and its id in brackets, such as `[own-check]`. The next plan and the next build see it too.

## Write it down

```sh
wl plan start explain-checks --lesson own-check "Say how our checks are run"
```

That is a small change to the guidance of the repository, approved and merged like any other. `wl lessons` then follows it
under `Adopted:`, and says whether the next builds repeat the problem. After three it can tell.

When something is solved and still appears, take its notes away:

```sh
wl lessons --retire clear-dates --note "The test no longer depends on the hour"
```

## What can go wrong

| Message | What to do |
| --- | --- |
| `… is not a current lesson for this repository.` | Use one of the ids that `wl lessons` shows today |
| `… has no build notes to retire.` | Name the build whose notes the lesson repeats |

## Next

- [Rules and templates](rules-and-templates.md), for where the guidance of a repository goes

<!-- navigation: npm run docs writes it -->

---

[← Know what a step costs](costs.md) · [All the pages](../pages.md) · [Stop, drop or clean up →](stop.md)
