<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl build**

# wl build

Start, finish or commit the build of an approved spec.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl build start](#wl-build-start)
- [wl build finish](#wl-build-finish)
- [wl build commit](#wl-build-commit)
- [wl build note](#wl-build-note)
- [wl build answer](#wl-build-answer)
- [wl build answer --spec](#wl-build-answer---spec)
- [wl build unreproduced](#wl-build-unreproduced)
- [wl build remove](#wl-build-remove)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl build start

Check the base, and prepare the branch and the worktree of an approved change.

```text
wl build start <slug> [--limit <n>] [--review-rounds <n>] [--recheck-base] [--update]
               [--settings commit|use|leave] [--guide <name>] [--json]
```

| Option | What it does |
| --- | --- |
| `--limit <n>` | How many attempts at the checks it has. Without it, the setting limit. |
| `--review-rounds <n>` | How many reviews it can have in all, when a minimum holds it back. |
| `--recheck-base` | Run the checks of the base again, even when they passed on the same files. |
| `--update` | Bring the changes of the default branch to a build that has started. |
| `--settings commit\|use\|leave` | What to do with settings that nobody committed: commit, use or leave them out. |
| `--guide <name>` | The guide that the model reads for this step. Without it, the one of its settings. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/build-start@1` or `wholeloop/build-update@1`.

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

## wl build finish

Say whether the change can be committed, or what is missing.

```text
wl build finish <slug> [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/build-finish@2`.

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

## wl build commit

Commit exactly the files that passed the checks.

```text
wl build commit <slug> --message "<subject>" [--why "<paragraph>"] [--by policy] [--json]
```

| Option | What it does |
| --- | --- |
| `--message "<subject>"` | The subject of the commit. |
| `--why "<paragraph>"` | Why the change was needed, for the body of the commit. |
| `--by policy` | policy, when a policy that you gave accepts results. Without it, it is you. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/build-commit@1`.

```text
$ wl build commit clear-dates --message "feat(dates): name the month"
Committed 9f2c41b on feat/clear-dates. Open a pull request with wl pr clear-dates.
```

## wl build note

Record why a check failed when the fault was of the check itself.

```text
wl build note <slug> "<cause>" [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/build-note@1`.

## wl build answer

Say why the code stays as it is after a finding of the review.

```text
wl build answer <slug> <finding> "<reason>" [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/build-answer@1`.

## wl build answer --spec

Send a finding back to the plan, because the spec does not decide it.

```text
wl build answer <slug> <finding> --spec "<what it has to decide>" [--json]
```

| Option | What it does |
| --- | --- |
| `--spec "<what it has to decide>"` | What the spec has to decide. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/build-answer@1`.

## wl build unreproduced

End the correction of an error that could not be seen here.

```text
wl build unreproduced <slug> --tried "<what you looked at>" --missing "<what is needed>" [--json]
```

| Option | What it does |
| --- | --- |
| `--tried "<what you looked at>"` | What was looked at to see the error. |
| `--missing "<what is needed>"` | What would be needed to see it. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/build-unreproduced@1`.

## wl build remove

Delete files of the change, inside its worktree.

```text
wl build remove <slug> <path>... [--keep] [--json]
```

| Option | What it does |
| --- | --- |
| `--keep` | Only stop tracking them. The files stay on the disk. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/build-remove@1`.

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | The checks, a criterion or the review did not pass. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl plan](plan.md) · [All the pages](../../pages.md) · [wl check →](check.md)
