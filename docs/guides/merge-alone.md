# Merge with nobody there

Take a change from its draft to the default branch without a person, and stop when the branch fails.

<!-- contents: npm run docs writes them -->
- [Go to ready with nobody there](#go-to-ready-with-nobody-there)
- [Let a policy merge](#let-a-policy-merge)
- [The last look before each action](#the-last-look-before-each-action)
<!-- end of the contents -->

## Go to ready with nobody there

A draft is where an unattended run usually ends, because `ready` and an integration branch need your review of those
exact files. You can grant a policy that counts the review by angles instead:

```sh
wl config set review-minimum 10 --user
wl policy grant --until ready --points spec,result,ready --review angles --kinds fix --paths src,test
```

```text
A review by angles counts for result and ready: 4 angles, minimum 10.
Nobody reads a change before it is ready. Merging it is yours.
```

This is the whole path of an item with `wl factory --watch`:

| Step | Who decides | What it needs |
| --- | --- | --- |
| Take the item from the queue | The policy | An item with the label of the queue, and allowance left |
| Approve the spec | The policy, `spec` | The criteria of the item, word for word |
| Build | `wl check` | Every check and criterion passed |
| Review | The angles | [The minimum](unattended-reviews.md#hold-an-unattended-build-back) on exactly those files |
| Commit | The policy, `result` | The two above |
| Open the draft | The policy | Paths and size inside the grant |
| Mark it ready | The policy, `ready` | The checks of the host ended and passed, and nothing was asked |
| Advance the integration branch, with `--until integrated` | The policy, `integrate` | A ready pull request on that branch |

The watch looks at the checks of the host at each pass, so no run stays open for them. With an integration branch it waits
for them, because the next item starts from this one. `wl run` waits for them too. Both wait for up to 30 minutes. A host that has not reported any check a minute after the push counts as one without checks.

**What does not count.** A review below the minimum, one that is not complete, or one of other files. If you accepted what a
review left open, that is your decision and not a review that passed, so the change waits for `wl policy review`. A finding
of yours on the same files always goes first.

**What you granted is kept.** The policy keeps the angles and the minimum that you saw. If one of them is lowered later, in
the repository or by you, the review stops counting until you grant the policy again, and `wl policy show` says so.
Raising them needs nothing.

**What stays with you.** Merging into the default branch, unless you [grant that too](#let-a-policy-merge), a PRD, a [release or a step of a rollout](release-alone.md#release-and-widen-with-nobody-there), a message, the checks that
only a person can do, and the [decision after a release](release-alone.md#decide-what-its-numbers-already-say). Maintenance still ends at a draft. The repository can also ask for
a person with its approval rules or forbid paths, and that narrows any grant.

**What you can see.** The pull request, `wl status` and `wl policy report` name the policy and the scores, and say that no
person read the change. `wl policy override <slug> ready --note "<why>"` replaces the decision with yours.

Without `--review`, or with `--review person`, these points wait for your review.

### A change that alters its own checks

When a change touches [what decides that it passes](../reference/evidence.md#when-a-change-alters-its-own-checks), such as the script behind
a check, the policy does not commit it, mark it ready or merge it. It waits for you once, with the lines that say what
changed. `wl policy review <slug>` accepts those exact files, and the work goes on.

If you want nobody there for these changes either, say it in the grant:

```sh
wl policy grant --until ready --points spec,result,ready --review angles --check-changes
```

It needs `--review angles`, because the reviewers are told what changed and look at it. No preset includes it. The pull
request and `wl policy report` say that a policy accepted it.

## Let a policy merge

A policy can also merge what it left ready. No preset includes it and `wl setup` does not offer it: you name the end and
the point, and you read what it needs before you give it.

```sh
wl policy grant --until merged --points spec,result,ready,merge --review angles --kinds fix --merges 3
```

```text
wl merges into main with nobody there, up to 3 changes a day.
  It needs   the 2 checks that the repository requires, passed on the exact commit
             a review from 4 angles, 8 or more in each
             its task still open, asking for the same
             a branch that has the last main
  It never   goes around a protected branch, or merges without a check
  It uses    squash
  After it   it waits for the pipeline of main. If that fails, it stops and prepares the way back
  To end it  wl policy revoke, or wl factory stop
Grant it? [y/N]
```

`--preview` shows the same and grants nothing. A client that asks for you has to show it first, and only your answer after
that gives the policy.

At each pass, the factory looks at the pull requests that it left ready, the oldest first, and merges at most one:

| What it asks | When it is not there |
| --- | --- |
| The checks that count ended and passed on the reviewed commit | It waits. A check that failed gets [a follow-up](factory.md#get-a-draft-to-green) |
| At least one check passed | It is yours. A policy never merges without one |
| The code host says which checks it requires, or the same finished list is there in two passes in a row | It waits, because a host lists some checks when others have ended. A workflow that began and has not listed its checks counts as one that has not ended |
| The branch has the last commits of the default branch | It brings them in and checks again, and reviews again when that changed the files of the change |
| The review reached its minimum on those files, and nothing is open | It is yours |
| Its task is still open and [asks for the same](queue.md#look-at-the-task-again-before-others-see-the-work) | It is yours, with what changed. If the task cannot be read now, it waits |
| It does not [alter its own checks](#a-change-that-alters-its-own-checks), or you allowed that | It is yours, with what it alters |
| The code host lets it merge: approvals, code owners, rules, no conflict | It is yours, and `wl` says which rule |
| The rules of the branch can be read | It waits and says so. Rules that cannot be read are never taken for no rules, and a grant with `merge` is refused until they can |
| The day has a merge left | It goes on the next day, in UTC |

The rules of the repository always win. `wl` never asks for the merge of an administrator, and never changes a
protection. It names the exact commit, so one that arrives in between is not merged. With a merge queue on GitHub or a
merge train on GitLab, the change takes its place there, and `wl` follows it.

**After the merge.** Nothing else merges until the pipeline of the default branch ends:

| What the pipeline says | What the factory does |
| --- | --- |
| It passes, or the branch has none | Goes on |
| It has not ended after `merge-wait` minutes, 60 by default | Tells you, and goes on waiting |
| It fails, and the commit before had passed | Takes nothing new, opens a draft that takes the change back, and tells you |
| It fails, and the commit before had not passed | Takes nothing new and tells you. It takes nothing back |

A check can still arrive after the others passed, such as the one of a deployment. So `wl` goes on
looking at that commit for `merge-watch` minutes, 60 by default, and a check that fails in that time
is treated in the same way. The next merge and the release do not wait for it.

If the change was released already, its rollout stops where it is. After that time nobody looks at
that merge again, and `0` looks only once.

It goes on when the branch passes again, or when you say so with `wl factory start`. Merging the draft that goes back is
yours. With `--revert` in the grant, the policy merges it too, when its checks pass and it leaves exactly the files that
passed before.

**How it merges.** `merge-method` is `detect`, which uses what the code host has as the usual way, or `squash`, `merge` or
`rebase`. New work starts from what was merged. Your own checkout is never moved, so run `git pull` when you come back.

**What you can see.** A comment on the pull request, `wl status`, `wl view`, `wl factory report` and `wl policy report` say
which policy merged it and with what evidence, and that no person read the change. `wl release <slug>` records the merge
when you want to go on with the release, or [the policy does it](release-alone.md#release-and-widen-with-nobody-there).

**How to stop it.** `wl factory stop` ends the factory, and `wl policy revoke` takes the grant away. Both also stop a merge
that was not asked for yet: `wl` looks once more [just before each action](#the-last-look-before-each-action). A repository can forbid it for everybody, whatever a policy says:

```sh
wl config set policy-person merge --shared
```

This never covers a pull request that `wl` did not build, the proposals of maintenance and of signals, or a deployment.

## The last look before each action

Reading a code host, a tracker or a number takes time, and you can change your mind meanwhile.

So `wl` reads the policy, the decisions that you kept and the state of the factory again just before
everything that others see: a merge, taking one back, a release, a step of a flag, a card, a task
and a comment.

When one of them no longer allows it, nothing is done, and the next pass decides again from what is
there.

Two things go on after `wl factory stop`: a flag goes back when its numbers say that there is harm, and work that was
active ends on its integration branch. The cards and the comments of that work wait, and the factory writes them when you start it again.

What is going to be done is written down first. If `wl` ends in the middle, the next pass looks at what the host has before
it asks again, so a merge, its comment and the change that takes it back happen once.

<!-- navigation: npm run docs writes it -->

---

[← Take tasks from a tracker](queue.md) · [All the pages](../README.md) · [Release with nobody there →](release-alone.md)
