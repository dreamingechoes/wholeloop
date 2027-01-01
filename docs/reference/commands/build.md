<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl build**

# wl build

> **In short.** Prepares a folder for a change, says whether it can be accepted, and commits exactly the files that
> passed.

<!-- generated: usage -->

```text
wl build start
wl build finish
wl build commit
wl build note
wl build answer
wl build answer --spec
wl build unreproduced
wl build remove
```

**Class:** [provisional](../stability.md)

<!-- end: usage -->

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you use it](#when-you-use-it)
- [In your client](#in-your-client)
- [In a terminal](#in-a-terminal)
- [Options](#options)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## When you use it

| You want | Run |
| --- | --- |
| A model to build an approved plan | `/wl-build`, in your client |
| To write the code yourself, with the same checks | `wl build start`, [`wl check --for`](check.md), `wl build finish` and `wl build commit` |
| To go on with a build that stopped, or bring in the main branch | `wl build start` again |

## In your client

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-build clear-dates` | `$wl-build clear-dates` | `@wl-build clear-dates` |

`note`, `answer`, `unreproduced` and `remove` are for the model: they are how it tells `wl` something that is not in the
code. [Build a change](../../steps/build.md) shows a complete one.

## In a terminal

**Start it.** It says where to write, and what the checks are:

```text
$ wl build start clear-dates
Started clear-dates on feat/clear-dates.
Building in ~/.wholeloop/projects/dates-5b0e7c91d2/worktrees/clear-dates/: edit files there; your
checkout is not touched.
Setup: none; declare one with wl config set setup "<command>" if the checks need it.
Spec: ~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates/spec.md
Guide: ~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates/guide.md (standard)
Checks: test
Base: all checks pass.
Attempts: 0 of 3 used. Check with wl check --for clear-dates.
Approvals: spec-and-result
Verify: standard
```

**See the result**, once the checks passed:

```text
$ wl build finish clear-dates
Last check (attempt 1 of 3): ✓ test
Criteria:
  ✓ The month has its name: test "the month has its name" passed in test; test "the month has its
    name" fails without the change, passes with it
  ◦ An invoice is easy to read: for the person
dates.js      | 7 ++++++-
 dates.test.js | 1 +
 2 files changed, 7 insertions(+), 1 deletion(-)
Write ~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates/summary.md for the reviewer before the
commit. The pull request begins with it.
Ready to commit once the person approves: wl build commit clear-dates --message "<subject>"
For an independent review first, the person can run /wl-review clear-dates in a new session; it
reads ~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates/change.diff.
```

**Commit it.** This is your approval of the result:

```text
$ wl build commit clear-dates --message "feat(dates): name the month"
Committed 9f2c41b on feat/clear-dates. Open a pull request with wl pr clear-dates.
```

If a file changed after the checks, it commits nothing and says `Files changed after the last check.`

## Options

<!-- generated: options -->

### wl build start

Check the base, and prepare the branch and the worktree of an approved change.

```text
wl build start <slug> [--limit <n>] [--review-rounds <n>] [--recheck-base] [--update]
               [--settings commit|use|leave] [--guide <name>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--limit <n>` | How many attempts at the checks it has. Without it, the setting limit. | You read the failures, and one more attempt can solve them |
| `--review-rounds <n>` | How many reviews it can have in all, when a minimum holds it back. | The review asks for something small, and the rounds are over |
| `--recheck-base` | Run the checks of the base again, even when they passed on the same files. | A check depends on something outside the files, such as a service |
| `--update` | Bring the changes of the default branch to a build that has started. | The main branch moved, or the pull request has conflicts |
| `--settings commit\|use\|leave` | What to do with settings that nobody committed: commit, use or leave them out. | You changed the settings of the project and did not commit them |
| `--guide <name>` | The guide that the model reads for this step. Without it, the one of its settings. | This change needs more care, or less |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/build-start@1` or `wholeloop/build-update@1`.

### wl build finish

Say whether the change can be committed, or what is missing.

```text
wl build finish <slug> [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/build-finish@2`.

### wl build commit

Commit exactly the files that passed the checks.

```text
wl build commit <slug> --message "<subject>" [--why "<paragraph>"] [--by policy] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--message "<subject>"` | The subject of the commit. | Always. It follows the rules of your repository |
| `--why "<paragraph>"` | Why the change was needed, for the body of the commit. | The reason is not evident in the subject |
| `--by policy` | policy, when a policy that you gave accepts results. Without it, it is you. | Never by hand: it is how a run says that your policy accepted it |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/build-commit@1`.

### wl build note

Record why a check failed when the fault was of the check itself.

```text
wl build note <slug> "<cause>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/build-note@1`.

### wl build answer

Say why the code stays as it is after a finding of the review.

```text
wl build answer <slug> <finding> "<reason>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/build-answer@1`.

### wl build answer --spec

Send a finding back to the plan, because the spec does not decide it.

```text
wl build answer <slug> <finding> --spec "<what it has to decide>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--spec "<what it has to decide>"` | What the spec has to decide. | The model found something that the plan leaves open |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/build-answer@1`.

### wl build unreproduced

End the correction of an error that could not be seen here.

```text
wl build unreproduced <slug> --tried "<what you looked at>" --missing "<what is needed>" [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--tried "<what you looked at>"` | What was looked at to see the error. | A correction starts from an error that nobody could see |
| `--missing "<what is needed>"` | What would be needed to see it. | The same: it says what would help |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/build-unreproduced@1`.

### wl build remove

Delete files of the change, inside its worktree.

```text
wl build remove <slug> <path>... [--keep] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--keep` | Only stop tracking them. The files stay on the disk. | A file should stay in the disk, and not in Git |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/build-remove@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | The checks, a criterion or the review did not pass. | Read what failed. The next attempt starts from there |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Build a change](../../steps/build.md) · [How a criterion is proven](../evidence.md) ·
[Settings of the checks](../settings/checks.md)

<!-- navigation: npm run docs writes it -->

---

[← wl plan](plan.md) · [All the pages](../../pages.md) · [wl check →](check.md)
