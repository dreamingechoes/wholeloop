<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Open a pull request**

# Open a pull request

> **In short.** The change is committed. `wl` opens a draft that shows what was asked, how each part is proven and what
> is left to look at. You say when it is ready, and you merge it.

[Define](research.md) &nbsp;→&nbsp; **Build:** [Build](build.md) · [Review](review.md) · **Pull request** &nbsp;→&nbsp;
[Release](release.md) &nbsp;→&nbsp; [Learn](learn.md)

<!-- contents: npm run docs writes them -->
## Table of contents

- [Why this step exists](#why-this-step-exists)
- [Do it](#do-it)
- [What it leaves](#what-it-leaves)
- [Situations that you will meet](#situations-that-you-will-meet)
- [From a terminal](#from-a-terminal)
- [Make it yours](#make-it-yours)
- [Questions](#questions)
<!-- end of the contents -->

## Why this step exists

Whoever reviews a pull request asks the same three questions: what is this for, how do you know that it works, and where
should I look? The answers were in a conversation that the reviewer cannot see.

`wl` has them recorded, so the description says them. It opens as a draft, because *here it is* and *please look at it*
are different things, and the second one is yours to say.

**Use it** when the change is committed. It is also the way to propose
[a branch that you wrote](#a-branch-that-you-wrote) without a plan. **Do not push** to that branch by hand while `wl`
follows it: it only publishes commits that it saw pass.

## Do it

### 1. Say yes to the draft

There is no skill of its own. The one that builds offers it after the commit:

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-build clear-dates` | `$wl-build clear-dates` | `@wl-build clear-dates` |

```text
Yes, I approve it. Commit it and open the draft.
```

This is what Claude Code answered in a real session. We cut some lines, and a model does not say it twice in the same
way:

> I committed the change as `285a246` on `feat/clear-dates` and opened the draft pull request:
> https://github.com/example/dates/pull/1
>
> - **Review (optional):** run `/wl-review clear-dates` in a new session for an independent look.
> - **Merge:** that's yours to do. Once it's merged, `wl release clear-dates` records it.

### 2. Read it as the reviewer will

Open it on your code host. If something needs a sentence more, write it there: what you add around the part of `wl`
stays when it is updated.

### 3. Correct what comes back

```mermaid
flowchart LR
  open[wl opens a draft]:::ship --> host[The code host runs its checks]:::ship
  host -- one failed, or a comment asks for a change --> fix(Correct it on the same branch):::make
  fix --> open
  host -- all passed --> ready{{You mark it ready}}
  ready --> merge{{You merge it}}
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef make fill:#ede9fe,stroke:#6d28d9,color:#2a1065
  classDef ship fill:#dcfce7,stroke:#15803d,color:#052e16
```

| What happens | What you write |
| --- | --- |
| A check of the host failed | `/wl-build clear-dates`. It reads why, corrects it and runs your checks again |
| A reviewer asked for a change | The same. It has the comments in front, and shows you what it would do |
| You do not agree with a comment | Answer it yourself. `wl` never speaks for you or resolves a comment |

### 4. Mark it ready, and merge it

Both are yours, on the page of the pull request. When it is merged, [tell `wl`](release.md), because from there it can
be measured.

## What it leaves

A draft with the template of your repository, or with one of ours:

- **What changes, and why**, from the summary of the build.
- **Each criterion with its evidence:** the test that proves it, and whether it failed before.
- **What a person has to look at**, as a list with boxes.
- **What was not proven.** It is there too, and it is the most useful part for whoever reviews.

If the work came from an issue, the merge closes it.

## Situations that you will meet

**It conflicts with the main branch.** Run `wl build start clear-dates --update`. It brings the main branch in, and the
conflicts are resolved and checked as any other change.

**Somebody pushed to your branch.** `wl` refuses to write over it. Look at what they did. If it is right, bring it to
your folder and check it again.

**You want to try it on the preview.** With the address of your site in `site`, `wl` runs
[the checks for after the release](learn.md) on the preview of your host, before anybody has it.
[A rehearsal on the preview](../reference/measures.md#a-rehearsal-on-the-preview).

**You want it merged without you.** That needs a permission with its limits, that you give once:
[Merge without anybody watching](../guides/merge-alone.md).

### A branch that you wrote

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

Write the summary in that file, then run `wl pr short-dates`. After a new commit, run `wl pr start` again: it publishes
nothing that it did not check.

## From a terminal

```text
$ wl pr clear-dates
Opened a draft pull request: https://github.com/example/dates/pull/1
…
$ wl pr clear-dates --status
https://github.com/example/dates/pull/1 at 9f2c41b07d6e58a3c1b4f0927ae6d85b3c7f1e02: OPEN, CI none.
```

`--status` only reads. `CI none` means that this repository runs no checks on its host.
[All the options of `wl pr`](../reference/commands/pr.md).

## Make it yours

| You want | Do this |
| --- | --- |
| Your own shape for the description | Name your file in `pr-template`, or keep the template that your repository has. [Templates](../guides/rules-and-templates.md#use-your-own-templates) |
| To mark it ready from here | `wl pr clear-dates --ready` |
| To write it again with what is recorded now | `wl pr clear-dates --update` |
| The checks of the release on the preview | `wl config set site <address>` |

[All the settings of places](../reference/settings/places.md).

## Questions

**Does it work with GitLab?** Yes, and there it is a merge request. `wl` uses `gh` or `glab`, with the account that you
already have in them.

**Does it push with force?** Never.

**Can I open it by hand?** Yes. Then `wl` does not know it, and you can still
[measure what it did](learn.md#a-change-that-was-not-built-with-wl).

| When it says | Do this |
| --- | --- |
| `… has no committed build.` | Finish the build first |
| `This repository has no origin remote to push to.` | Add an `origin` that points to GitHub or GitLab |
| `The push of … was rejected, probably because the remote branch has changed.` | Look at the remote branch. Somebody pushed to it |
| `… no longer holds the build of … as it was committed, so wl cannot vouch for it.` | Put the branch back where it was, or open the pull request by hand |
| `Success not rehearsed: …` | There was no preview to try. Look at it yourself, or give `wl` [access to it](../reference/measures.md#a-rehearsal-on-the-preview) |

<!-- navigation: npm run docs writes it -->

---

[← Review a change](review.md) · [All the pages](../pages.md) · [Release a change →](release.md)
