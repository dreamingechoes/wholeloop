<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **Files**

# Files

Where the records, the settings and the working files are, and who can reach them.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Where everything lives](#where-everything-lives)
- [What is kept to save time](#what-is-kept-to-save-time)
- [What a client can reach](#what-a-client-can-reach)
<!-- end of the contents -->

## Where everything lives

`wl` adds nothing to your checkout. It keeps three kinds of files:

| What | Where |
| --- | --- |
| Specs, briefs, other working files and build worktrees | One folder for each repository in `~/.wholeloop/projects/` |
| Your settings, and the record of what happened | The [store](../glossary.md#q-to-s), which `wl doctor` names and only `wl` writes |
| Settings, recipes and lessons that a team shares | `.wholeloop/` in the repository, once somebody runs a command with `--shared` or adds one |

The folder of a repository comes from its path. Two repositories, or two clones of one, never
share a file, and you can build in all of them at the same time. `wl open <slug>` prints the
folder and the worktree of a piece of work, so there is no path to remember.

A criterion names a script in that folder as `.wholeloop/work/<slug>/<file>`, wherever the folder
is. A build worktree has a link with that name, and `wl` finds the script when it runs the
criterion anywhere else.

- **Another place.** `WHOLELOOP_PROJECTS` moves the folder, for example to a larger disk.
  `WHOLELOOP_HOME` moves the store, and the folder with it. When `wl` cannot write in one of them, it
  stops before it changes anything, and says which folder it is and how to allow it.
- **In the repository.** `wl config set workspace repository` keeps working files and worktrees in
  `.wholeloop/work/` and `.wholeloop/worktrees/`, which Git ignores. Add `--user` for every
  repository, or set `WHOLELOOP_WORKSPACE=repository` for one command. Use it when the checks run in a
  container that mounts only the repository. A tool that reads every file, such as a
  formatter without ignore rules, then sees the worktrees too: list `.wholeloop/` in its own
  ignore file.
- **Work that already started.** A piece of work ends where it began. New work uses the new place.
- **A repository that moved.** Run `wl repo moved <old-path>` from its new location. It links the
  history, settings and working files again and repairs the build worktrees.

## What is kept to save time

Two things can be deleted whenever you want. `wl` says the same without them, only later:

| What | Where |
| --- | --- |
| The state of each run that has been quiet for an hour | `state.json`, beside its `events.jsonl` in the store |
| The compiled code of `wl`, which Node.js writes | `~/Library/Caches/wholeloop` on macOS, `~/.cache/wholeloop` or `XDG_CACHE_HOME` on Linux |

The events are always the truth. A state counts only while it names the events that it comes from and the
version of `wl` that read them, so a file that is old, cut or edited is read again from its events.

## What a client can reach

`wl install <client>` allows the client to edit `~/.wholeloop/projects/`, with one entry in its
settings. It names the file and the entry, keeps the rest of the file as it is, and `wl uninstall`
takes back only that entry. When it cannot change the file safely, it prints the lines for you
to add. `wl doctor` says whether each client has access.

That entry covers the folders of all your repositories, so an interactive session in one can
edit the working files of another. It does not cover the store. A turn that `wl` starts receives access
to its own worktree and working files only, whatever your settings allow.

<!-- navigation: npm run docs writes it -->

---

[← What the factory does](factory.md) · [All the pages](../pages.md) · [What can change →](stability.md)
