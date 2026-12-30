<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Build a change**

# Build a change

> **In short.** You approved a plan. The model writes the change in a folder of its own, `wl` runs your checks until
> they pass, and you look at the result. After your yes, exactly those files are committed.

[Define](research.md) &nbsp;→&nbsp; **Build:** **Build** · [Review](review.md) · [Pull request](pull-request.md)
&nbsp;→&nbsp; [Release](release.md) &nbsp;→&nbsp; [Learn](learn.md)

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

*Done, all the tests pass* is a sentence, and a model can write it without running anything. It can also be true for a
version of the files that has changed since.

Here nobody has to believe it. `wl` runs the checks itself, keeps what they said about each file, and commits those
files and no others. If one letter changes afterwards, it asks for the checks again.

**Use it** after you approve a plan. You can leave it working: your own checkout keeps its branch and your open files.
**Do not use it** when the main branch is already broken. `wl` looks at that first and stops, so that an old failure
never costs an attempt.

## Do it

### 1. Start it

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-build clear-dates` | `$wl-build clear-dates` | `@wl-build clear-dates` |

The name is the one of the plan. If you do not remember it, `wl next` has it.

### 2. Let it work

```mermaid
flowchart LR
  spec[(The approved plan)] --> build(Write the change):::make
  build --> check[wl runs the checks and the criteria]
  check -- failed --> build
  check -- passed --> look{{You look at the result}}
  look -- change this --> build
  look -- yes --> commit[wl commits what passed]
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef make fill:#ede9fe,stroke:#6d28d9,color:#2a1065
```

It has three attempts, unless you say another number. After each one it reads what failed and corrects it. If the third
fails too, it stops and shows you why, because a fourth guess rarely helps.

You can do something else. It asks you only if the plan turns out to be wrong, or if the attempts end.

### 3. Look at the result

This is what Claude Code answered in a real session. We cut some lines, and a model does not say it twice in the same
way:

> The build passes its checks and is ready for your approval. Nothing is committed yet.
>
> | Criterion | Result |
> | --- | --- |
> | Date written in words | Passed; the test fails without the change |
> | Same day in any time zone | Passed; the test fails without the change |
> | Year is still written | Passed, with and without the change |
>
> **Left to you:** check that a real invoice shows the day it was issued.
>
> **Do you approve this for commit, or do you want changes?** For an independent review first, run
> `/wl-review clear-dates` in a new session.

*The test fails without the change* is the important part: `wl` also ran the new test on the old code. A test that
passes in both cases, as the third one, does not prove that this change did it. Here it is right, because the year was
already there.

Then do what is **left to you**. It is the part that no program can judge.

### 4. Say yes, or what to change

| You answer | What happens |
| --- | --- |
| *Yes, commit it* | Those files are committed, and it can [open the pull request](pull-request.md) |
| *The year is not needed* | It changes the plan if the plan said so, then the code, and runs the checks again |
| *Review it first* | Open a new session and [review it](review.md) there |
| Nothing | It waits. The folder stays as it is |

With [QA](qa.md) on, the checks start a sequence. QA tests the approved criteria, then the
angles review the code. A correction starts again with the checks. Run `wl build finish clear-dates`
for the next command and the cases that need attention.

## What it leaves

- **One commit** on a branch of its own, such as `feat/clear-dates`, with the rules for messages that your repository
  has.
- **The evidence of each criterion:** which test, whether it failed before, who looked. It goes to the pull request.
- **A summary** for whoever reviews it, `summary.md`: why it was made, what was rejected and where to look.
- **The folder** where it was built, until you run `wl clean clear-dates`. `wl open clear-dates` shows where it is.

[How a criterion is proven](../reference/evidence.md) explains each sign, and what happens when a change alters its own
tests.

## Situations that you will meet

**The checks fail before it starts.** The main branch is broken. Correct that in a change of its own, and start again.

**A new folder needs something first.** The dependencies are not installed there, or a file such as `.env` is missing,
because Git ignores it. Say it once: `setup` has the command that prepares a folder, and `worktree-links` the files that
are shared.

**It stops after three attempts.** Read the failures. Usually the plan asks for something that cannot be true, and it is
quicker to change the plan than to give it more attempts.

**You want to change something by hand.** Do it in the folder of the build. Then ask for the checks again, or run
`wl check --for clear-dates`.

**The main branch moved while it was working.** Run `wl build start clear-dates --update`. It brings the changes in, and
everything is checked again.

**You closed the client.** Ask for the same build again. It goes on where it was, with the attempts that were left.

## From a terminal

You can write the code yourself, and let `wl` do the rest. Run every command from your own repository:

```text
$ wl build start clear-dates
Started clear-dates on feat/clear-dates.
Building in ~/.wholeloop/projects/dates-5b0e7c91d2/worktrees/clear-dates/: edit files there; your
checkout is not touched.
…
Base: all checks pass.
Attempts: 0 of 3 used. Check with wl check --for clear-dates.
…
```

Write the change in that folder, and check it:

```text
$ wl check --for clear-dates
✓ test  0.3s
PASS (1 checks, 0.3s)
Criteria:
  ✓ The month has its name: test "the month has its name" passed in test; test "the month has its
    name" fails without the change, passes with it
  ◦ An invoice is easy to read: for the person
Attempt 1 of 3.
```

See what would be committed, and commit it. The commit is your approval of the result:

```text
$ wl build finish clear-dates
Last check (attempt 1 of 3): ✓ test
…
$ wl build commit clear-dates --message "feat(dates): name the month"
Committed 9f2c41b on feat/clear-dates. Open a pull request with wl pr clear-dates.
```

To have a model do it while you are away, use `wl run clear-dates`. All the options:
[`wl build`](../reference/commands/build.md) and [`wl check`](../reference/commands/check.md).

## Make it yours

| You want | Do this |
| --- | --- |
| Not to be asked twice | `wl config set approvals spec`: your yes to the plan is enough, and what passed is committed |
| More attempts, this time | `wl build start clear-dates --limit 5` |
| Your dependencies in each new folder | `wl config set setup "<command>"` |
| Other readers before the commit | `wl config set review-minimum 8`. [It is held back](../guides/angles.md#hold-a-build-back-until-it-is-good-enough) until they agree |
| Branches with your own names | `wl config set branch "{type}/{issue}-{slug}"` |

[All the settings of the checks](../reference/settings/checks.md).

## Questions

**Which checks does it run?** The ones of your project: its tests, its types, its rules. `wl check --list` shows them,
and where it found each one.

**Can it make a check pass by changing the check?** It can change a test, as anybody. When it does, `wl` says it
[and asks you](../reference/evidence.md#when-a-change-alters-its-own-checks) before it counts.

**Can I build several at the same time?** Yes, one in each session. Each one has its folder.

| When it says | Do this |
| --- | --- |
| `The base already fails its checks…` | Correct the base in a change of its own, then start again |
| `… behind origin/…` | Run `git pull --ff-only` on that branch, then start again |
| `The branch … already exists…` | It is from other work. Rename it, remove it or set another `branch` pattern |
| `Setup failed in the build's worktree: …` | A new folder needs something. Set `setup`, or link the ignored file with `worktree-links` |
| `Attempt limit (…) reached for ….` | Read the failures. Then correct the plan, or give it more with `--limit` |
| `Files changed after the last check.` | Run `wl check --for <name>` again. Only what passed is committed |
| `The pre-commit hook changed …, so nothing was committed.` | The changes of your hook stay. Check them again, then commit |

<!-- navigation: npm run docs writes it -->

---

[← Split a large idea](slice.md) · [All the pages](../pages.md) · [Check acceptance criteria →](qa.md)
