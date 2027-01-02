<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **Checks**

# Checks

Which commands prove a change, how they are found and what happens when one cannot run.

## The checks of a project

`wl` proves a change with the commands your project already uses, whatever its language and tools. Any
command is a check: it proves a change when it ends with 0. `wl setup` asks which ones they are, and what
has to run before them in a new copy of the project, when it does not find them on its own:

- **A task runner goes first** (Make, just, Task), because it has what the developers of the project use. A
  target that runs everything, `check`, `ci`, `verify` or `validate`, runs alone. Otherwise `typecheck`, `lint` and
  `test`, and the languages add only what it does not name.
- **The scripts of `package.json`** follow the same rule and run with the package manager of the lockfile (npm,
  pnpm, yarn or bun). npm's placeholder test script is ignored.
- **The usual tools of a language**, when a file of the project says that it uses them: Python, Go, Rust, Java and
  Kotlin with Gradle or Maven, .NET, Ruby, PHP, Elixir, Swift, and C or C++ with CMake.
- **The packages of a workspace**, when its root has no check of its own.

Each of these is a [convention](../extending/convention.md#the-file): one file with data that you can replace, or add
for a tool that is not here. `wl check --list` says which file and which convention each check comes from. It reads
the files of the project and runs nothing. In any other project, `wl setup` asks.

To choose the checks yourself, declare them, which overrides detection. They are yours
for this repository. Add `--shared` to write them to `.wholeloop/config.json` for your team:

```sh
wl config add-check test "./run-tests"
wl config add-check api "cd services/api && ./run-tests"
wl config set setup "./install-tools"
wl check --list
```

`setup` is what a new copy of the project needs first.

Your own checks are not part of the repository, so the pull request lists the ones that ran. If
they change after a build starts, its report and the pull request name what changed.

Commit a shared file, or leave it as the only change: `wl build start` then commits it on its own,
before the build, so it never mixes with the change being reviewed. The commit names what changed,
such as `chore(wholeloop): update the site setting`.

When slices start from the same uncommitted change, each branch carries that commit: `wl build
start` and the pull request name the other branch, and whichever merges second takes it in with
nothing to resolve. `wl check --list --for <slug>` lists a build's checks and its criterion commands
without running them or spending an attempt.

Inside a build worktree, `wl config` reads and writes that checkout's shared config. The build
commits those edits with its other changes. `wl check` warns when checks from the main checkout are
missing.

Run `wl config copy-checks` from the worktree or `wl config copy-checks --for <slug>` from the main
checkout to bring in the missing names and keep the worktree's own commands.

Ctrl-C ends the check that is running, with every process it started, and removes what `wl` prepared
to try a test without the change. The same happens with any other command that `wl` runs, and when the
terminal is closed. An interrupted check spends no attempt. If a check takes too long to leave, press
Ctrl-C again to end it at once.

Where there is no terminal, as in the turn of a model, `wl check` says each minute what it is still doing.

On the code of before, a test can wait for what only the change has, as when a server starts as soon as it is imported. That
comparison ends when it prints nothing for three minutes, or for five times what the check took with the change when that is longer. It proves
nothing then, and the evidence says why.

A check whose command does not exist, or has no permission to run, is told apart from one that fails:

```text
? lint   could not run: linter was not found
✓ test   3.1s
FAIL (1 of 2 checks could not run)
```

The gate still fails, because nothing passes without having run. A build spends no attempt on it: it
stops and says what to install. A tool that a check starts by itself, and whose absence the check
reports with an exit code of its own, is an ordinary failure.

A dependency needs only the manifest edit. The next `wl build start` or `wl check` for that
worktree reruns setup when its dependency files change, before a check attempt. Detected setup
refreshes the lockfile after a manifest-only dependency edit. Commit the resulting lockfile with
the manifest.

<!-- navigation: npm run docs writes it -->

---

[← Settings of places and appearance](settings/places.md) · [All the pages](../pages.md) · [How a criterion is proven →](evidence.md)
