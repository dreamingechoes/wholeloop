# Stop, drop or clean up

End a piece of work at any step, and leave nothing behind.

## Stopping after any step

You can use one step and nothing else. A finished brief ends by itself, and so does a problem that
you put on hold or drop. A problem that you decided to solve, or an approved spec, waits for its next
step until you say that it ends there:

```sh
wl done export-orders --note "the platform team builds it"
```

It stays in the record as `done`, with its document, and `wl next` skips it. Planning from it or
building it opens it again. `wl done` refuses work that has a build, and names the step that is due.

Take the document wherever you need it, without the notes that `wl` keeps at its top:

```sh
wl open slow-search --print
wl open slow-search --to docs/research/slow-search.md
```

`--print` writes the brief, problem, spec or PRD and nothing else, so another tool can read it.
`--to` writes a new file in the repository. It never writes over one that exists.

## Dropping work

When you decide to stop a piece of work before it merges, run `wl drop <slug> "<reason>"`. The
run stays in the record as `dropped`, with its reason in `wl status`, and `wl next` skips it.
Its recorded checks remain evidence for `wl lessons`. Dropping it does not count as a check failure.

`wl drop` prints `wl clean` for the local build and separate commands for the draft pull
request and remote branch it finds. Run `wl drop` again to see what remains. With `--json`, the
commands are under `cleanup`. If the change has already merged, use `/wl-learn` to record a
remove decision and start a new plan with `--after`.

## Cleaning up a build

After a merge or a drop, run `wl clean <slug>` from the main checkout. It removes the worktree and
then the local branch. If the worktree holds uncommitted or untracked files, the command names up to
five and stops. Review them before using `wl clean <slug> --discard`. The command reports what it
removed and what it kept.

A branch with commits beyond the merge, or checked out elsewhere, is kept. Your checkout and the
remote branch stay in place. `--json` returns `removed` and `kept`; running the command again
reports what remains.

Without a slug, `wl clean` looks at the `.wholeloop/work` and `.wholeloop/worktrees` folders of a
repository that no longer uses them. It names the work that still needs them, or the files in
them that `wl` did not write, such as the script of a criterion. Nothing is removed until you run
`wl clean --old-folders`, which refuses while any open work reads its files there.

<!-- navigation: npm run docs writes it -->

---

[← Learn from what repeats](lessons.md) · [All the pages](../README.md) · [Give a policy and try it first →](policy.md)
