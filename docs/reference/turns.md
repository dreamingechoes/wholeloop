<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **What a turn may do**

# What a turn may do

What a model can run, read and receive in a turn that `wl` starts by itself, with `wl run` or as a factory.

A turn does one step without a conversation, such as a plan or a build. `wl` reads its own records afterwards to know what happened, and
never what the turn says about itself. The pull request, the merge and the release need no model: `wl` does them.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Which commands it can run](#which-commands-it-can-run)
- [Which variables it receives](#which-variables-it-receives)
- [What it can reach](#what-it-can-reach)
- [What a text from outside can do](#what-a-text-from-outside-can-do)
- [When the client says nothing](#when-the-client-says-nothing)
- [When it ends suddenly](#when-it-ends-suddenly)
- [What it costs](#what-it-costs)
<!-- end of the contents -->

## Which commands it can run

Only plain `wl` commands run in its shell. The client refuses the rest, so a refused command never runs. What happens next
depends on what it was:

| Refused | What the run does |
| --- | --- |
| A look at the repository, as `ls`, `cat`, `grep`, `rg`, `git status`, `git log` or `git diff`, or a filter that only prints. Also in a loop or a condition | Goes on. The model reads files with its own tools |
| A file of the checkout written with the shell, as in `cat > titles.js <<'EOF'` | Goes on. The model writes files with its own tools |
| A project check, or a command that a criterion names | Goes on, and the model runs `wl check` |
| A start of the app, with the text of `app-start` | Goes on. `wl check` starts it when a criterion needs it |
| `git add` or `git commit` | Goes on. Only `wl` commits |
| A script written in the command, when [nobody answers its questions](../guides/answer.md#let-the-model-settle-a-question) | Goes on without it |
| Any other chain around a `wl` command, or `wl` called by its path | One more turn, with the rule |
| A read outside the checkout before the step has its result | One more turn, with the rule |
| The fifth of these in one turn, or a turn that ends without its result because of one | One more turn, with the rule |
| Anything else: `git push`, `git reset`, a commit with `--no-verify`, another server, an edit outside the allowed paths, any other redirection to a file | The run stops for you |

The extra turn is given once for each step. A refusal by `wl` itself also stops the run. Inside a turn `wl` refuses what
belongs to another step, to another change or to you. It lets the model look at its work, as with `wl status`, `wl log`,
`wl open <slug>` and `wl qa show`. Every turn counts towards the
limits, and the report shows what was refused.

## Which variables it receives

| Who | What it receives |
| --- | --- |
| The turn of the client | What any program needs, the sign-in of that client and the names in `turn-env` |
| The checks, the setup, the app, the hooks and the command of a goal | The same without the sign-in of the client |
| `wl` itself, when it publishes, reads a queue or tells you something | Everything, because no model works there |

What any program needs is `PATH`, `HOME`, the user, the language, the time zone, the temporary folder, the folders of
version managers and package managers, the names for Git commits, `WHOLELOOP_*` and a proxy without a password.
[Limit what a turn can reach](../guides/isolation.md) says how to add one.

## What it can reach

| What | On this machine | In an [environment that passed](../guides/isolation.md#require-walls-that-hold) |
| --- | --- | --- |
| Your files, keys and other projects | A turn can read what you can | Out of reach |
| The records, the policy and the queue of `wl` | Protected by the permissions of the client | Out of reach |
| Variables | Only the names of the list | Only the names of the list |
| The network | Whole | The addresses that you named |
| The checks of the change | Run as you, without the sign-in of the client | Without your files, your sign-in and the network |
| The checkout of the run, and the history of the repository | Can be read | Can be read |
| What the turn sends to the service of its model | Everything that it reads | Everything that it reads |

Your own sessions, a research and what you run in that checkout are always on this machine.

## What a text from outside can do

A task, a comment, an error or a log can be written by somebody that you do not know. `wl` gives it to the model quoted, as
evidence. It cannot change the approved spec, the allowed paths, the commands or the policy. A model can still believe
something false that it says, so read the change as you would read one from a stranger.

## When the client says nothing

A connection that never ends, or a question that nobody will answer, can hold a turn until its limit of time. A turn that
says nothing and has no command at work ends before. A test that takes forty minutes is not silence.

| Client | Limit | Longest silence in the recorded turns |
| --- | --- | --- |
| Claude Code | 15 minutes | 41 seconds, in 268 turns |
| Codex | 15 minutes | 80 seconds, in 84 turns |
| OpenCode | Only the time of the turn | It does not say when a command begins, so silence proves nothing |

What the turn used is counted, its work stays, and the step is tried once more. The second time, the task stops and says for
how long the client said nothing and what it did last. A model that you run yourself can need more:
`wl config set turn-silence 60` changes the limit for every client, and `none` takes it away.

## When it ends suddenly

A full memory, a power cut or the system can end `wl` without asking. Everything that it starts is written down before it can
do anything: clients, readers, checks, the setup, the formatter, the app and the criteria. The next `wl` that records
something, or the next look of the factory, ends what was left before any new work.

| What it finds | What it does |
| --- | --- |
| The process that it wrote down | Ends it, with everything in its group |
| Another program with the same number | Nothing. It is not ours |
| The first process is gone, and others of its group go on | Ends the group when one of them has the mark of that turn |
| A process with nothing that says whose it is | It goes on. You read its number once, and how to look at it |
| A container of a turn or of a check | Asks its wrapper to remove it |

What holds depends on where the turn runs:

- **In a container, nothing stays.** That is one reason to have [walls](../guides/isolation.md).
- **On your computer**, a program that leaves its group on purpose can go on.
- **With systemd**, the service also ends its own processes. It does not see the containers, and macOS has nothing like it.

A turn that is stopped in order has three seconds, so that a `wl` inside it can end its check.

## What it costs

Each turn has a limit of time from the policy, and a part of its tokens. `wl` reads what the client writes down while it
works, and ends the turn when its part is used. What it did stays, and its last answer
[can pass the limit](../guides/costs.md#set-a-limit). When a client records no usage, the turn counts all that it was
allowed. When its records cannot be read, the cost is unknown and no more work starts.

<!-- navigation: npm run docs writes it -->

---

[← How a result is measured](measures.md) · [All the pages](../pages.md) · [What the factory does →](factory.md)
