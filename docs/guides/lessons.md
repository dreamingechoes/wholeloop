<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Learn from what repeats**

# Learn from what repeats

> **In short.** `wl` looks at your changes together, and says what goes wrong again and again. You decide whether to
> write it in the repository, and it follows whether that helped.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Find what repeats](#find-what-repeats)
- [Write it down](#write-it-down)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

You have corrected the same thing in the third pull request. Whoever builds the next one does not know it, because every
session starts from zero.

Some builds in this repository. A pattern needs at least two.

## Find what repeats

```text
$ wl lessons
No pattern recurs in at least 2 of the 1 builds in this repository yet.
Looked for, in 1 builds and 1 decision after release: checks failing first, criteria failing first,
builds fixing their own check, criteria wl could not verify, builds out of attempts or followed up,
a failing base, changes sent back after release.
```

In a client, use the skill of [Learn](../steps/learn.md) without a name. When there is one, it comes with its evidence,
a suggestion and its id in brackets, such as `[own-check]`. The next plan and the next build see it too.

## Write it down

```sh
wl plan start explain-checks --lesson own-check "Say how our checks are run"
```

That is a small change to the guidance of the repository, approved and merged like any other. `wl lessons` then follows
it under `Adopted:`, and says whether the next builds repeat the problem. After three it can tell.

When something is solved and still appears, take its notes away:

```sh
wl lessons --retire clear-dates --note "The test no longer depends on the hour"
```

## Situations that you will meet

**It says that nothing repeats.** Good, or too early. With less than five changes there is rarely a pattern.

**You see a pattern that it does not.** It only knows what it records. Write the rule yourself in the guidance of the
repository, as in [Rules and templates](rules-and-templates.md).

**The rule is there, and it still happens.** `wl lessons` says so after three builds. A sentence that nobody can check
is easy to forget: make it a check, or a [question of the reviews](../extending/angle.md).

## Questions

**Does it change our rules by itself?** No. It proposes a change, and you approve it like any other.

**Does it look at people?** No. It looks at builds: which checks fail first, which criteria cannot be verified and which
changes were sent back.

| When it says | Do this |
| --- | --- |
| `… is not a current lesson for this repository.` | Use one of the ids that `wl lessons` shows today |
| `… has no build notes to retire.` | Name the build whose notes the lesson repeats |

**Related:** [Learn from a change](../steps/learn.md) · [Rules and templates](rules-and-templates.md) ·
[`wl lessons`](../reference/commands/lessons.md)

<!-- navigation: npm run docs writes it -->

---

[← Know what a step costs](costs.md) · [All the pages](../pages.md) · [Stop, drop or clean up →](stop.md)
