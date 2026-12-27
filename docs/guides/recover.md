<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Recover after a crash**

# Recover after a crash

> **In short.** Nothing that was finished is lost. Run the same command again: `wl` looks at what exists already,
> repairs what was left halfway and goes on.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Go on](#go-on)
- [What it does first](#what-it-does-first)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

The computer restarted, the battery died, you closed the wrong window or the client stopped in the middle of something.

Nothing is lost. Each step is recorded when it happens, so a restart or a closed terminal only loses the step that was
in the middle.

## Go on

| What was running | What to do |
| --- | --- |
| A session of your client | Open it and invoke the same skill again, as in `/wl-build <slug>` |
| `wl run` | Run `wl run <slug>` again |
| `wl factory --watch` | Start it again. It recovers the interrupted runs before new work |
| The factory service | Nothing. Your system starts it again |

`wl status` shows such a run as interrupted, with its step and the hour.

## What it does first

1. It ends the client that was left behind, only when it is surely the same process.
2. It puts the working files back. If you changed the spec meanwhile, your text stays, and the other one is kept as
   `spec.interrupted.md`.
3. It looks for a commit or a pull request that exists already, and records it instead of making another.
4. It goes on in a new conversation, with the answer that you had given.

The turn that was interrupted counts towards the limits. When `wl` cannot be sure, for example because a client may
still be running, it parks the run and tells you. It deletes nothing.

## Situations that you will meet

**A build stopped in the middle of writing a file.** Its folder may have half a change. `wl` keeps the files that were
there and runs the checks again, so an incomplete change is never taken as good.

**The commit was made, and the pull request was not.** `wl` finds the commit and opens the pull request. It does not
make another commit.

**You edited the plan while it was down.** Your text stays. The other one is kept beside it, to compare.

**`wl` says that a program may still be running.** It will not start a second one on the same files. Look at that
process, end it if it is really forgotten, and run the command again.

## Questions

**Do I have to clean something first?** No. Clean only when a message asks for it, and never before you look.

**Did it charge me twice?** The turn that was interrupted was already used, and its work may be done again. The steps
that had ended are not repeated.

| When it says | Do this |
| --- | --- |
| `The client of an interrupted review may still be running (process …).` | Look at that process. When it has ended, run it again |
| `The interrupted start has commits or uncommitted changes.` | Look at them. `wl clean <slug> --discard` removes them, and then start again |
| `Another review of … is running.` | Wait for it, or end that command |

A lock file from an earlier version does not say who has it. The message names the file, and you can remove it once no
`wl run` or `wl factory` works there.

**Related:** [Follow the work](follow-the-work.md) · [Files](../reference/files.md)

<!-- navigation: npm run docs writes it -->

---

[← Know what happened while you were away](away.md) · [All the pages](../pages.md) · [Choose models →](models.md)
