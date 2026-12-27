<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Build a change**

# Build a change

You get a commit on its own branch with exactly the files that passed every check and every criterion.

<!-- contents: npm run docs writes them -->
## Table of contents

- [At a glance](#at-a-glance)
- [When to use it, and when not to](#when-to-use-it-and-when-not-to)
- [How it works](#how-it-works)
- [Example](#example)
- [Options that matter](#options-that-matter)
- [What can go wrong](#what-can-go-wrong)
<!-- end of the contents -->

## At a glance

| | |
| --- | --- |
| Command | [`wl build`](../reference/commands/build.md) and [`wl check`](../reference/commands/check.md) |
| Skill | `/wl-build` in Claude Code, `$wl-build` in Codex, `@wl-build` in OpenCode |
| Reads | The approved spec, the code and the rules of the repository |
| Leaves | One commit, with the evidence of each criterion |
| You decide | Whether the result is right, unless your [approvals](../reference/settings/approvals.md) say that the spec was enough |

## When to use it, and when not to

Use it after you approved a spec. You can leave it working: your own checkout keeps its branch and your open files,
because the build has a folder of its own.

Do not use it when the base is broken. `wl` checks that first and stops, so that an old failure never costs an attempt.

## How it works

```mermaid
flowchart TB
  spec[(The approved spec)] --> base[wl checks the base]
  base --> build(Write the change):::make
  build --> check[wl runs the checks and the criteria]
  check -- failed --> left[Attempts left?]
  left -- yes --> build
  left -- no --> stop{{You decide}}
  check -- passed --> look{{You look at the result}}
  look -- change this --> build
  look -- yes --> commit[wl commits what passed]
  commit --> done[(The commit)]
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef make fill:#ede9fe,stroke:#6d28d9,color:#2a1065
```

1. `wl` checks that the base passes and is up to date, and prepares a branch in a worktree.
2. The model writes the change there.
3. `wl` runs the checks and each criterion itself. What the model says about them does not count.
4. When something fails, the model reads the output and tries again, three times unless you say another number.
5. When everything passed, you see the result with its evidence.
6. `wl` commits those files. If one changed since the check, it refuses until they are checked again.

For a fix or a new feature, `wl` also runs the new test without the change. A test that passes in both cases proves
nothing, and [the evidence says so](../reference/evidence.md).

## Example

In Claude Code. The words of a model change from one time to another:

> **You:** `/wl-build clear-dates`
>
> **Claude:** The build passes its checks and is ready for your approval. Nothing is committed yet. […]
>
> | Criterion | Result |
> | --- | --- |
> | Date written in words | Passed; the test fails without the change |
> | Same day in any time zone | Passed; the test fails without the change |
> | Year is still written | Passed, with and without the change |
>
> **Left to you:** check that a real invoice shows the day it was issued. […]
>
> **Do you approve this for commit, or do you want changes?** For an independent review first, run `/wl-review clear-dates`
> in a new session.

In a terminal, where you write the code in the folder that `wl build start` prints. Every command is run from your own
repository:

```text
$ wl build start clear-dates
Started clear-dates on feat/clear-dates.
Building in ~/.wholeloop/projects/dates-5b0e7c91d2/worktrees/clear-dates/: edit files there; your
checkout is not touched.
…
Base: all checks pass.
Attempts: 0 of 3 used. Check with wl check --for clear-dates.
…
$ wl check --for clear-dates
✓ test  0.3s
PASS (1 checks, 0.3s)
Criteria:
  ✓ The month has its name: test "the month has its name" passed in test; test "the month has its
    name" fails without the change, passes with it
  ◦ An invoice is easy to read: for the person
Attempt 1 of 3.
$ wl build finish clear-dates
Last check (attempt 1 of 3): ✓ test
…
$ wl build commit clear-dates --message "feat(dates): name the month"
Committed 9f2c41b on feat/clear-dates. Open a pull request with wl pr clear-dates.
```

The commit is your approval of the result. Before it, write [`summary.md`](../reference/documents.md#a-summary) next to the
spec, for whoever reviews the change.

## Options that matter

| Option or setting | What it changes |
| --- | --- |
| `approvals` | Whether you approve the spec, the result, both or none |
| `--limit <n>` | How many attempts it has |
| `--update` | Brings the last default branch to a build that already started |
| `setup` and `worktree-links` | What a new folder needs before the checks can run, such as a dependency install or `.env` |
| `review-minimum 8` | [Reviewers](../guides/angles.md#hold-a-build-back-until-it-is-good-enough) that did not write it have to agree before the commit |
| `branch` | How the branches are named, as in `{type}/{issue}-{slug}` |

All of them: [`wl build`](../reference/commands/build.md) and [the settings of the checks](../reference/settings/checks.md).

## What can go wrong

| Message | What to do |
| --- | --- |
| `The base already fails its checks…` | Correct the base in a change of its own, then start again |
| `… behind origin/…` | Run `git pull --ff-only` on that branch, then start again |
| `The branch … already exists…` | It is from other work. Rename it, remove it or set another `branch` pattern |
| `Setup failed in the build's worktree: …` | A new folder needs something. Set `setup`, or link the ignored file with `worktree-links` |
| `Attempt limit (…) reached for ….` | Read the failures. Then give it more with `--limit`, or correct the spec |
| `Files changed after the last check.` | Run `wl check --for <slug>` again. Only what passed is committed |
| `The pre-commit hook changed …, so nothing was committed.` | The changes of your hook stay. Check them again, then commit |

An interrupted build goes on with the same `wl build start <slug>`.

<!-- navigation: npm run docs writes it -->

---

[← Plan a change](plan.md) · [All the pages](../pages.md) · [Review a change →](review.md)
