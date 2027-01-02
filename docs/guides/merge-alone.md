<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Let a policy merge**

# Let a policy merge

> **In short.** With one more permission, a change goes from its task to your default branch without a person. `wl`
> looks at every condition first, and stops everything when that branch fails.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Go as far as ready](#go-as-far-as-ready)
- [Merge too](#merge-too)
- [When the default branch fails](#when-the-default-branch-fails)
- [Changes that alter their own checks](#changes-that-alter-their-own-checks)
- [Stop it](#stop-it)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

Your drafts have been good for some weeks, and merging them is only a click that arrives late. This is the step where a
mistake reaches others, so give it last.

**Do not use it** when a merge puts the change in front of people at once and you have no way back. Stop at *ready* and
keep the click.

You need:

- Some weeks of drafts that you did not have to correct. This is the step where a mistake reaches others.
- A code host with checks that run on each pull request. A policy never merges without one.
- [A minimum for the reviews](angles.md#hold-a-build-back-until-it-is-good-enough), because nobody else reads the
  change.

## Go as far as ready

```sh
wl config set review-minimum 8 --user
wl policy grant --until ready --points spec,result,ready --review angles --kinds fix --paths src,test
```

The draft is marked ready once the checks of the host passed and nobody asked for anything. Merging it stays with you,
and the pull request says that no person read it.

## Merge too

Read what it needs first. `--preview` gives nothing:

```text
$ wl policy grant --until merged --points spec,result,ready,merge --review angles --merges 3 --preview
Nothing is granted yet. This is what the policy would let wl do:
…
Nobody reads a change before it is merged.
A change that alters how it is checked waits for you. --check-changes lets the policy accept it.
Its turns and their checks work behind walls, which wl tries before the policy counts.
wl merges into main with nobody there, up to 3 changes a day.
  It needs   the check that the repository requires, passed on the exact commit
             a review from 4 angles, 8 or more in each
             its task still in the queue, because nothing reads one task here (tasks.item)
             a branch that has the last main
  It never   goes around a protected branch, or merges without a check
  It uses    squash
  After it   it waits for the pipeline of main. If that fails, it stops and prepares the way back
  To end it  wl policy revoke, or wl factory stop
…
```

Then give it without `--preview`. At each pass, the factory merges at most one pull request, the oldest first.
[What a merge needs](../reference/factory.md#what-a-merge-needs) has every condition. The rules of your repository
always win: `wl` never goes around a protected branch and never uses the permission of an administrator.

```mermaid
flowchart TB
  ready[(Ready)] --> look[wl looks at every condition]:::ship
  look -- something is missing --> you{{It is yours}}
  look -- all there --> merge[wl merges it]:::ship
  merge --> main[The checks of the default branch]:::ship
  main -- passed --> next[The next one]:::ship
  main -- failed --> back[A draft that takes it back]
  back --> you
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef ship fill:#dcfce7,stroke:#15803d,color:#052e16
```

## When the default branch fails

The factory merges nothing else, takes nothing new, opens a draft that takes the change back and tells you. Merging that
draft is yours, unless you grant `--revert`. It goes on when the branch passes again, or with `wl factory start`.

`merge-watch` says for how many minutes it goes on looking, because some checks arrive late.

## Changes that alter their own checks

When a change touches [what decides that it passes](../reference/evidence.md#when-a-change-alters-its-own-checks), such
as the script behind a check, it waits for you. `wl policy review <slug>` accepts those exact files. To let the policy
accept these too, add `--check-changes`.

## Stop it

| You want to | Command |
| --- | --- |
| Pause everything | `wl factory stop` |
| End the permission | `wl policy revoke` |
| Forbid it for everybody in this repository | `wl config set policy-person merge --shared` |

Both also stop a merge that was not asked for yet: `wl` looks once more just before it.

## Situations that you will meet

**It does not merge, and everything looks green.** `wl status` names the condition that is missing. Most often, the host
asks for the approval of a person, or the task changed after it was taken.

**A person asked for a change in the draft.** It is not merged. `wl` corrects it once, when the comment is on a line,
and leaves the rest to you.

**The change touches its own tests.** Tests can change with the code. What waits for you is a change in what decides
that the tests pass, such as the script that runs them.

**You want to look at them anyway.** Stop at `ready`, and merge five of them in the morning with your coffee. It is a
good place to stay.

## Questions

**Can it go around our branch rules?** No. It never uses the permission of an administrator, and your rules always win.

**How many can it merge while I sleep?** The ones that you write in `--merges`, one after another. Each one waits for
the checks of the one before.

**Who appears as the author of the merge?** The account of `gh` that `wl` uses. The pull request says that a policy
decided it and that no person read it.

| When it says | Do this |
| --- | --- |
| `The code host does not accept … here.` | Choose one of the ways that it names with `merge-method` |
| `The code host did not say how this repository merges.` | Check that `gh` or `glab` can read the repository, then grant it again |
| `The code host refused the merge of …: …` | Read the rule that it names. Usually an approval or an owner is missing |
| `The pipeline of … failed after the policy merged … as …` | Look at the draft that takes it back, and decide |

**Related:** [What a merge needs](../reference/factory.md#what-a-merge-needs) · [Let a policy release](release-alone.md)

<!-- navigation: npm run docs writes it -->

---

[← Take tasks from a tracker](queue.md) · [All the pages](../pages.md) · [Let a policy release →](release-alone.md)
