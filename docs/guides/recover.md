<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Recover after a crash**

# Recover after a crash

You will have interrupted work go on from its last recorded step, without anything done twice.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Go on](#go-on)
- [What it does first](#what-it-does-first)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

Nothing is lost. Each step is recorded when it happens, so a restart or a closed terminal only loses the step that was in
the middle.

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

The turn that was interrupted counts towards the limits. When `wl` cannot be sure, for example because a client may still
be running, it parks the run and tells you. It deletes nothing.

## What can go wrong

| Message | What to do |
| --- | --- |
| `The client of an interrupted review may still be running (process …).` | Look at that process. When it has ended, run it again |
| `The interrupted start has commits or uncommitted changes.` | Look at them. `wl clean <slug> --discard` removes them, and then start again |
| `Another review of … is running.` | Wait for it, or end that command |

A lock file from an earlier version does not say who has it. The message names the file, and you can remove it once no `wl
run` or `wl factory` works there.

## Next

- [Know what happened while you were away](away.md)

<!-- navigation: npm run docs writes it -->

---

[← Know what happened while you were away](away.md) · [All the pages](../pages.md) · [Choose models →](models.md)
