<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **How a criterion is proven**

# How a criterion is proven

What counts as evidence, for a test, a command and the running app, in any language.

<!-- contents: npm run docs writes them -->
## Table of contents

- [What passed is what is committed](#what-passed-is-what-is-committed)
- [The evidence of a test in any stack](#the-evidence-of-a-test-in-any-stack)
- [When a change alters its own checks](#when-a-change-alters-its-own-checks)
<!-- end of the contents -->

## What passed is what is committed

A result is about the files that every check saw. `wl` looks at them before the checks and after them:

| What it finds | What it does |
| --- | --- |
| Nothing changed | The result counts |
| Something changed, whoever wrote it | All the checks run once more on the files of now, in the same attempt |
| It changed again in the second round | There is no result and no attempt. It names the files |

So a tool that corrects the style, or that writes generated files, passes in one attempt. A tool that writes another
date or number each time never gives the same files twice. Say which ones do not count, and they are committed as the last
run left them, and named in the pull request:

```sh
wl config set rewritten-files "reports/**,build-info.txt"
```

A file that is in `.gitignore` but still tracked is pointed out, since removing it from the index stops this. A file that
changes and goes back to what it was while a check runs is not seen, because `wl` compares only the start and the end.

**Files that Git ignores are not in the commit.** The checks here can find one, and nobody else will. When there are new
ones that neither the setup nor the checks wrote, `wl` opens a clean copy of what it would commit, prepares it and runs the
checks there. If they fail, and pass with those files, the attempt fails and names them:

```text
Git ignores lib/words.js, so the commit would not have it, and the checks fail without it.
Correct .gitignore, or put what the change needs where Git does not ignore it.
```

When the copy cannot say, as in a project that needs something that only your machine has, the change goes on and the
pull request says which files they are. A policy leaves such a change with you, unless it has
[`--check-changes`](../guides/merge-alone.md#changes-that-alter-their-own-checks).

A criterion checked by app command runs against the change while it runs. The repository declares
how its app starts once, with `wl config set app-start "<command>"`; `wl config detect` proposes a
`dev` or `start` script and never applies it, and `wl plan start` prints `App:` when it is set.

After the checks pass, `wl check --for` starts `app-start` from the worktree on a free loopback port
with `PORT`, `HOST` and `WHOLELOOP_APP_URL` set, waits until every `app-ready` entry answers with a
status below 400, runs each app command with `WHOLELOOP_APP_URL`, and stops the app's whole process
group.

The app starts once per attempt and serves every app criterion in spec order, so state an earlier
criterion creates is there for the next. Data comes from `app-start` itself, such as a seed before
the server, and a login flow reads its test credentials from the environment, never from the spec.

`app-ready` can list loopback URLs for other services the start command runs, such as an API next to
a frontend. A flow across several pages is one criterion checked by a script in the spec's folder,
using `fetch` or the repository's own browser test tool; `wl` ships no browser.

An app that exits with an error or does not answer within `app-timeout` leaves its criteria `not
run`, with the reason and its last output lines, and they go to the reviewer. `wl plan check` and
`wl plan approve` refuse app criteria while `app-start` is unset, and Success lines cannot use them.

When `run.project` is bound, app criteria are `not run`: serving a port from another environment is
not supported yet, and running the app on the person's machine instead would undo that choice.

For a `fix` or `feat` with passing checks and criteria, wl tries each named test attributable to a
configured test file on the build's recorded base commit. It applies only the files matched by
`test-paths` in a disposable detached worktree, prepares what the base declares and runs the same
check that reported the test.

The build and the person's checkout stay untouched. Each trial records the test result with and
without the change; the pull request includes that proof next to the criterion.

Passing app commands are tried the same way: `wl` starts the app from the base checkout and runs
them from the build's worktree, so a script in the spec's folder is the same on both.

One that fails on the base is `sensitive` and counts as the proof a fix or feature needs; one that
passes on both is `kept`. A test named in the base test files that passes on both trees is `kept`,
with the evidence "passes with and without the change". A new test that passes on both is
`insensitive`.

With `test-sensitivity` set to `required`, an insensitive test fails its criterion, and a fix or
feature with test-backed criteria needs at least one sensitive test. A kept guard remains verified
even when the spec lacks sensitive proof. A failed base check explained by a sensitive test leaves
the other named results readable.

A test file that cannot even be loaded on the base, because it uses a module that the change adds,
is proof too: `wl` runs the check once more without that file, and accepts it when the check then
passes. Otherwise it names the file that fails there and its error.

With `reported` the build can commit and names the insensitive test. `off` skips the trial. Other
work types, such as a refactor, also skip the trial. A missing or ambiguous test file, unreadable
check output or a base failure unrelated to the test is reported as not tried. `wl config detect`
proposes test file patterns visible in the repository.

## The evidence of a test in any stack

Two things prove a criterion that names a test, and none depends on a tool that `wl` knows.

**Its name is in what the checks printed or wrote.** `wl` looks in this order:

| Where | When |
| --- | --- |
| A report in the JUnit format | `test-report` names it. Most tools can write one. It has to be from this run: an earlier one is refused |
| The lines of the project | `test-format` says how a line looks when a test passed and when it failed |
| The lines that `wl` knows | TAP, the marks of some common tools, and what the [convention](../extending/convention.md#the-file) of the project says, without any setting |
| A command | The criterion says `checked by command`, so no name is needed |

A criterion names a test by its words. Where a test is a function, `test_trims_the_ends`, `TestTrimsTheEnds` and
`trimsTheEnds()` are "trims the ends" too. All of the name has to be there, never a part of it.

`wl setup --try` says whether it can read the names, shows some lines when it cannot, and keeps a new way only
after it has read a test with it. A tool that prints `DONE trims titles in 3 ticks` and `BROKEN trims titles in
4 ticks` needs this:

```sh
wl setup --try "test-format=passed=DONE {name} in {any};failed=BROKEN {name} in {any}"
```

In a report, a test failed when it has a failure or an error inside, or when its `status` or its `result` says so. `wl`
knows the usual words, such as `failed`, `timedout` or `notrun`. With another word the criterion stays unproven and shows
it.

`{name}` is where the name is, `{any}` is what changes, and the rest of the line is as it is printed. Add
`skipped=<line>` when the tool can leave a test out. A result with several lines has one entry for each. `wl config set` writes the same setting without
trying it. What nothing reads stays unproven, and it never counts as passed.

**It fails without the change.** `wl` runs the check on the base with only the test files in place,
so it has to know which files are tests: `test-paths`. The project can answer that in `wl setup`
when no file has a usual name.

If the check stops before it names any test, as when a new test does not compile without its change,
`wl` runs it once more without that file, and takes it as proof when it then passes.

A test in the same file as its code cannot be tried apart: the pull request says so, and
`test-sensitivity` decides what happens.

## When a change alters its own checks

A change can touch what decides that it passes. `wl` compares both versions and says it, before you approve, in the pull
request, in `wl view`, in `--json` and to the reviewers:

```text
This change alters how it is checked:
  package.json: test runs something else (test)
  titles.test.js: 2 tests no longer run: trims titles, keeps accents (test)
```

| What changed | How `wl` knows |
| --- | --- |
| The script, target or task that a check runs, the ones it calls and the variables they use | The [convention](../extending/convention.md#the-file) of the project says how a file defines them |
| A file that one of those commands names, such as `ci/verify.sh` | It is a word of the command |
| The configuration of a tool that checks, in its own file or in a part of another one | It has the name of the tool |
| The pipeline of the code host | Its usual place |
| Anything else that decides | You name it: `wl config set check-files "ci/**,rules/**"` |
| Tests that ran on the base, and are skipped or do not run now | Their names, when `wl` can read them. If not, the test files that were deleted |

Each test of the base needs one of its own now. One that went to another file or group is paired
with a new one that has the same last name, so moving a test is not reported, and a second test with
the name of one that was deleted does not hide it.

When a tool only says how many tests a file has, their number is compared. A file that ran several
times has several totals, and each one of the base needs one of its own that is not lower, in any
order.

A name can have several results in a report. It failed if any of them failed. If none did, one with a word that `wl` does
not know leaves it unproven. If there is none of those either, it passed when any of them passed, and the ones that are
skipped now are reported too.

Another part of the same file, such as a new dependency, is not reported. Many of these changes are right, so nothing is
refused. But a test that runs in another way on the base cannot say that it fails without the change, so its criterion says
that it was not tried and why. The fix of a [signal](../guides/signals.md#let-the-factory-correct-them) always needs that proof. A policy leaves these changes to you, unless you
[allow them](../guides/merge-alone.md#changes-that-alter-their-own-checks).

**What `wl` cannot follow.** It reads commands and definitions, and never the code of a script. When `ci/verify.sh` calls
another script, or a tool reads a file with a name of its own, only `check-files` can name that file. `wl setup` asks for
them when a check names no file, target or tool of the project. A test that still runs and proves less than before is for
the reviewers.

A repository or person may bind `run.project` to a command wrapper to choose where checks, setup,
criterion commands, format and the detached sensitivity trial run. Local execution is the default.
`wl config detect` can propose `container-docker`; explicitly apply it to use a local image with the
worktree mounted and no container network or forwarded host variables.

An SSH wrapper can use a build host with a shared worktree. See the [extension
guide](../extending/environments.md#project-commands-in-another-environment) for both recipes and
how a wrapper reports an unavailable environment. Such a failure spends no attempt. The check record
and pull request name the environment used, and `wl doctor --all` shows the effective binding.

The turns that `wl` starts by itself can have an environment too, with `run.agent`. See
[Turns in another environment](../extending/environments.md#turns-in-another-environment).

If the spec needs correcting before the build's first commit, the person approves the change
and `wl plan approve <slug>` records it without stopping the build or resetting its attempts.
Run `wl check --for <slug>` again to check the new criteria before committing.

Before the person approves, `wl build finish` also lists what is worth a closer look because it
goes beyond the spec: deleted files, changed dependencies and lockfiles, CI or tooling
configuration, and files the spec never mentions. The pull request repeats the list. `/wl-plan` follows
[the guide of its model](../guides/models.md#choose-the-guide-that-a-model-reads).

When the work has an issue, `wl plan start --issue <n>` reads it with `gh` and the spec starts
from it: the issue's criteria and wording stay, and any change is listed under
`## Differences from the issue`, which the pull request repeats.

<!-- navigation: npm run docs writes it -->

---

[← Checks](checks.md) · [All the pages](../pages.md) · [Formats of the documents →](documents.md)
