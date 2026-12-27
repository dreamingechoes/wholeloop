# Build a change

Get the change on its own branch, with every check and every criterion passed on the files that are committed.

## Build and commit

`/wl-build <slug>`: `wl` first checks that the base passes, so an existing failure never costs an
attempt, and refuses a base that is behind origin, so the change never builds on code that is
already out of date. Without a network it says so and builds on the local base.

The agent then implements the spec on its own branch and runs `wl check` until the project's checks
pass, up to a limit. The build runs in its own worktree, in [your folder for the
repository](../reference/files.md#where-everything-lives): your checkout keeps its branch and any
uncommitted changes, and `wl` commands work from either place.

`wl open <slug>` prints where the spec and the worktree are, and `--editor` opens them.

A new worktree holds only what git tracks, so `wl` first links the ignored files listed in
`worktree-links`, such as `.env`, and runs the setup command: the one in `setup`, or the one the
lockfile implies (`npm ci` for `package-lock.json`, and likewise for the other
[conventions](../reference/checks.md#the-checks-of-a-project)). A failed setup cleans up the
worktree and branch it created.

Repeat `wl build start` after an interruption. If there are changes or new commits, review them
before discarding them with `wl clean <slug> --discard`. `wl config set worktrees off` builds on
your checkout instead.

When a check the agent wrote fails because of the check itself, it records why in one line with `wl
build note <slug> "<cause>"`, and `wl lessons` shows those causes once two builds have needed one.

A file the spec deletes, or one that becomes a build output and must leave the index, goes with `wl
build remove <slug> <path>...`, adding `--keep` to stop tracking it while it stays on disk. It
removes only files inside the build, outside `.wholeloop/`, and changes nothing when any path is
refused.

`wl build finish` says whether to ask you to review the result or commit and open the pull
request now, according to the build's approval level. `wl build commit` commits exactly what
passed.

## Names

Work is named the way a team would name it. The branch is `<type>/<issue>-<slug>` when the work
has an issue (`wl plan start finance-tracker-cli --issue 42 "<idea>"`), and `<type>/<slug>`
otherwise. The commit subject and the pull request title are the same Conventional Commit line,
and an issue is linked with `Refs #42` in the commit and `Closes #42` in the pull request. The issue
of a [published slice](../guides/initiatives.md#publishing-a-plan) is linked with `Closes #42` in both.

A build only ever creates its branch. If a branch with that name already exists, locally or on
`origin`, for example from an earlier run of the same work, `wl build start` refuses and says what
to do; it never adopts, renames or deletes it.

To use another branch pattern, set it, with `--shared` when the team uses it too:

```sh
wl config set branch "{type}/{issue}-{slug}"
```

## Commit hooks

Every commit `wl` makes goes through the repository's `pre-commit` and `commit-msg` hooks, found
where git looks for them, including `core.hooksPath` as husky sets it. If a hook fails, nothing is
committed and `wl` shows its output. If `pre-commit` changes a file, for example by formatting it,
nothing is committed either: the change is kept, and the checks run again with `wl check`, so the
commit still holds exactly what passed. A `commit-msg` hook may rewrite the message.

<!-- navigation: npm run docs writes it -->

---

[← Plan a change](plan.md) · [All the pages](../README.md) · [Review a change →](review.md)
