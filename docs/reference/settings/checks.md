<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Settings](../settings.md) › **Settings of the checks**

# Settings of the checks

How a build is prepared, which files are tests and how `wl` reads what they print.

**Who** says who can set each one. *This repository* is the team, or you in one repository. *Anyone* adds you in
all of yours, with `--user`. *Only you* is about you, and no repository can decide it.

The checks themselves are not a setting. `wl` finds them, or you declare them with
[`wl config add-check`](../checks.md).

<!-- contents: npm run docs writes them -->
## Table of contents

- [Prepare a build](#prepare-a-build)
- [Read the tests](#read-the-tests)
- [Start the app](#start-the-app)
- [Examples](#examples)
<!-- end of the contents -->

## Prepare a build

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `setup` | What installs the tools of a new worktree. `detect` uses the file with your locked versions | `detect`, `none` or a command | `detect` | This repository |
| `format` | What formats the files before the checks, so that a commit hook has nothing left to do | `detect`, `none` or a command | `detect` | This repository |
| `worktree-links` | Files that Git ignores and a build needs. They are linked, and never copied | Paths with spaces, as in `.env`, or `none` | `none` | This repository |
| `turn-silence` | The minutes that a client can [say nothing](../turns.md#when-the-client-says-nothing) before its turn ends | From `1`, `auto` or `none` | `auto` | Anyone |
| `turn-env` | The variables that [a turn without you](../../guides/isolation.md#give-a-variable-to-the-checks) also gets | Names with commas, as in `DATABASE_URL,STORYBOOK_*`, or `none` | `none` | Anyone |

## Read the tests

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `test-paths` | Which files are tests. The list is below | Patterns with commas, as in `checks/**`, or `none` | The usual names | This repository |
| `test-report` | The files where the checks write [a report in the JUnit format](../evidence.md) | Files with commas, as in `reports/*.xml`, or `none` | `none` | This repository |
| `test-format` | How a line says that a test passed or failed | `detect`, or both, as in `passed=DONE {name} in {any};failed=BROKEN {name}` | `detect` | This repository |
| `test-sensitivity` | Whether a new test has to fail without the change: always, only say so, or do not try | `required`, `reported` or `off` | `required` | This repository |
| `check-files` | Files that [decide whether a change passes](../evidence.md#when-a-change-alters-its-own-checks) and that no command names | Paths with commas, as in `ci/**,rules/**`, or `none` | `none` | This repository |
| `rewritten-files` | Files that a check [writes differently each time](../evidence.md#what-passed-is-what-is-committed). They do not run the checks again | Paths with commas, as in `reports/**`, or `none` | `none` | This repository |

Without `test-paths`, a file is a test when it is in one of the usual folders or has one of the usual names:

```text
**/test/** **/tests/** **/__tests__/** **/spec/** **/Tests/** **/*.Tests/**
**/*.test.* **/*.spec.* **/*_test.* **/*_spec.* **/*-test.* **/*-spec.*
**/test_*.* **/*Test.* **/*Tests.* **/*Spec.*
```

## Start the app

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `app-start` | The command that serves the app on `$PORT`, for the criteria that need it | A command, as in `./serve` | Unset | This repository |
| `app-ready` | What answers once the app is ready | Paths, or addresses of this machine, with spaces, as in `/health` | `/` | This repository |
| `app-timeout` | How many seconds to wait for it | From `1` to `600` | `60` | This repository |

## Examples

### A new folder needs something before the tests can run

```sh
wl config set setup "make install"
wl config set worktree-links .env
```

Each build prepares its folder with that command, and finds there the `.env` that Git ignores. Without it, the first
check fails because something is not installed.

### `wl` does not understand what your tests print

```sh
wl config set test-format "passed=DONE {name} in {any};failed=BROKEN {name}"
```

A criterion *checked by test* is now proven by the name of the test. Before, `wl` only knew that the command ended well,
and said `?`. If your tests can write a report in the JUnit format, `test-report` is better.

### A criterion needs the app running

```sh
wl config set app-start ./serve
wl config set app-timeout 120
```

`wl check` starts the app, waits for it up to two minutes, asks it what the criterion says and stops it.

### Your tests cannot run on the old code

```sh
wl config set test-sensitivity reported
```

A new test that also passes without the change no longer stops the build. The evidence still says it, so whoever reviews
can see it.

`wl setup --try` proves the first three in a folder that is removed afterwards.

<!-- navigation: npm run docs writes it -->

---

[← Settings of research, plans and goals](plans.md) · [All the pages](../../pages.md) · [Settings of the reviews →](reviews.md)
