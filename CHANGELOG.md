# Changelog

What changes for you in each version of wholeloop, with the newest first. Read its part before you update.

What is *provisional* can change in any minor version, with a way to go on. What is *experimental* can change in any of them.
[What can change](https://github.com/dreamingechoes/wholeloop/blob/main/docs/reference/stability.md) has the class of each thing.

## 0.1.0 (not published yet)

The first version that can be installed from npm.

### What breaks

For who used `wl` from its repository before this version:

- **A policy from before the walls takes nothing new**, and what was open waits for you. **What to do:** run `wl policy grant` again.
- **A queue that a command of yours writes line by line** has to say that it is whole. Without that, `wl` takes nothing, because half a queue looks like a whole one. **What to do:** write `{"complete": true}` in its last line.

### New

- **One phase, or all of them.** Research, frame, plan, build, acceptance, review, pull request, release and learn. Each one is a skill of your client and a command of `wl`, and you can start or stop at any of them.
- **Only what passed is committed.** `wl` runs the checks of your repository and commits exactly the files that passed, with the evidence of each criterion.
- **You approve, and it is written down.** A model cannot approve a plan, a result or a permission for you.
- **Any stack.** `wl` finds the checks of a project from its own files, and you say the ones that it does not find.
- **Its clients** are Claude Code and Codex. The code hosts are GitHub and GitLab, with `gh` and `glab`.
- **From a terminal, without you there.** `wl run` takes one change, and `wl factory` the tasks of a tracker, as far as the policy that you gave and until the draft or the ready pull request.
- **Everything is seen in one place.** `wl status`, `wl log` and `wl view` say what needs you, what happened and what it cost.
- **Your records stay on your computer.** `wl` sends nothing to us.
- **Nothing is left running.** When a turn ends, also because `wl` itself was ended, no process of it stays. `wl factory stop --now` ends everything at once, and a client that stopped working is ended and tried once more.
- **One damaged record does not stop the rest.** A task or a policy that cannot be read is named and set aside, and the others go on.
- **A policy works inside walls.** `wl policy grant` tries them first, and says what each limit of tokens really holds. Going without them is said with `--without-walls`.

### Experimental

- **OpenCode** as a client.
- **What a policy does after a pull request is ready:** integrate it, merge it, release it, give it to more people and decide whether it stays.
- **Goals and maintenance that start alone.**
