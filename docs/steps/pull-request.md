<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Open a pull request**

# Open a pull request

You get a draft that shows what was asked, how each criterion is proven and what is left for you to look at.

<!-- contents: npm run docs writes them -->
## Table of contents

- [At a glance](#at-a-glance)
- [When to use it, and when not to](#when-to-use-it-and-when-not-to)
- [How it works](#how-it-works)
- [Example](#example)
- [A branch that you wrote](#a-branch-that-you-wrote)
- [Options that matter](#options-that-matter)
- [What can go wrong](#what-can-go-wrong)
<!-- end of the contents -->

## At a glance

| | |
| --- | --- |
| Command | [`wl pr`](../reference/commands/pr.md) |
| Skill | `/wl-build` in Claude Code, `$wl-build` in Codex, `@wl-build` in OpenCode. It opens it after the commit |
| Reads | The commit that passed, its evidence and the template of your repository |
| Leaves | A draft on GitHub or GitLab |
| You decide | When it is ready, and whether it is merged |

## When to use it, and when not to

Use it when the change is committed. It is also the way to propose [a branch that you wrote](#a-branch-that-you-wrote),
with the same checks and without a spec.

Do not push to that branch by hand while `wl` follows it. It publishes only commits that it saw pass.

## How it works

```mermaid
flowchart LR
  commit[(The commit)] --> open[wl opens a draft]:::ship
  open --> host[The code host runs its checks]:::ship
  host -- one failed --> fix(Correct it on the same branch):::make
  host -- a comment asks for a change --> fix
  fix --> open
  host -- all passed --> ready{{You mark it ready}}
  ready --> merge{{You merge it}}
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef make fill:#ede9fe,stroke:#6d28d9,color:#2a1065
  classDef ship fill:#dcfce7,stroke:#15803d,color:#052e16
```

1. `wl` pushes the branch and opens a draft. The description has the criteria with their evidence, in your template. When the
   work has an issue, the merge closes it.
2. If the change has [checks for after the release](learn.md), `wl` can try them now on the preview of your host.
3. When a check fails or somebody asks for a change, `/wl-build <slug>` opens the build again, on the same branch.
4. The draft is updated with each new commit that passed.
5. You mark it ready and merge it.

`wl` never pushes with force, never merges for you and never resolves a comment, unless
[a policy that you gave](../guides/merge-alone.md) says so.

## Example

In Claude Code, right after the commit. The words of a model change from one time to another:

> **You:** Yes, I approve it. Commit it and open the draft.
>
> **Claude:** I committed the change as `285a246` on `feat/clear-dates` and opened the draft pull request:
> https://github.com/example/dates/pull/1
>
> - **Review (optional):** run `/wl-review clear-dates` in a new session for an independent look.
> - **Merge:** that's yours to do. Once it's merged, `wl release clear-dates` records it. […]
>
> Success checks were not rehearsed: no production site origin is set. […]

In a terminal:

```text
$ wl pr clear-dates
Opened a draft pull request: https://github.com/example/dates/pull/1
…
$ wl pr clear-dates --status
https://github.com/example/dates/pull/1 at 9f2c41b07d6e58a3c1b4f0927ae6d85b3c7f1e02: OPEN, CI none.
```

## A branch that you wrote

`wl` can run the checks of a branch that it did not build, and open its draft with the result:

```text
$ wl pr start short-dates
Branch: short-dates, 1 commit over main, at 9f2c41b.
✓ test  node --test --test-reporter=spec  0.3s
Checks on that commit: PASS.
Not built with wl: no acceptance criteria or approval were recorded.
Description: ~/.wholeloop/projects/dates-5b0e7c91d2/work/short-dates/pr.md
Next: complete its summary, show it to the person, then run wl pr short-dates
```

Write the summary in that file, then run `wl pr short-dates`. After a new commit, run `wl pr start` again: `wl`
publishes nothing that it did not check. What you write around its part of the description stays.

## Options that matter

| Option or setting | What it changes |
| --- | --- |
| `--ready` | Marks the draft as ready |
| `--status` | Reads the checks and the comments, and changes nothing |
| `--update` | Writes the description again with what is recorded now |
| `site` | The address of your production. With it, the checks for after the release are [tried on the preview](../reference/measures.md#a-rehearsal-on-the-preview) |
| `pr-template` | [Your own shape](../guides/rules-and-templates.md#use-your-own-templates) for the description |

All of them: [`wl pr`](../reference/commands/pr.md) and [the settings of places](../reference/settings/places.md).

## What can go wrong

| Message | What to do |
| --- | --- |
| `… has no committed build.` | Finish the build first |
| `This repository has no origin remote to push to.` | Add an `origin` that points to GitHub or GitLab |
| `The push of … was rejected, probably because the remote branch has changed.` | Look at the remote branch. Somebody pushed to it |
| `… no longer holds the build of … as it was committed, so wl cannot vouch for it.` | Put the branch back where it was, or open the pull request by hand |
| `Success not rehearsed: …` | There was no preview to try. Look at it yourself, or give `wl` [access to it](../reference/measures.md#a-rehearsal-on-the-preview) |

When it conflicts with its base, run `wl build start <slug> --update`. It brings the base in, and the conflicts are
resolved and checked like any other change.

<!-- navigation: npm run docs writes it -->

---

[← Review a change](review.md) · [All the pages](../pages.md) · [Release a change →](release.md)
