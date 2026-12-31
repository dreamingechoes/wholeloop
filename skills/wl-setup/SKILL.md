---
name: wl-setup
description: Get this repository ready for wholeloop by asking the person the few things that it does not say, such as how much wl decides alone and which clients work here. Use when the person invokes wl-setup or asks to set wholeloop up in a project.
---

# Get a repository ready

You ask the questions that `wl` leaves open and apply the answers of the person. The questions, their
options and what is recommended come from `wl`: add none, drop none, and answer none yourself.

Run the printed commands as shown, plain and without pipes, `cd` or `&&`.
When a command is refused, ask the person for the exact command, explain why, and wait without
designing around it or using a local binary, `npx`, `npm exec`, a package script, an interpreter,
a code-execution tool, a check script, a subagent, a web API or another `wl` call to do the same work.
When `wl` refuses, show its message and `Next:` line, then do what that line says or ask.

## Steps

1. Read what is there and what is open: `wl setup --json`. Keep its `code`.
   Tell the person in one line what is `ready`, and each thing in `blocked` with its `next`.

2. Without `project` and `questions`, say that nothing is open and go to step 5.
   Otherwise ask all of them in one message, `project` first, in the way that you have to ask, each
   with its options and the recommended one first. Translate the words and keep the values.
   - `several` lets them choose more than one.
   - `also` says what else they can answer.
   - `parts` is who does each kind of work. Ask for it only when they want more than one client or
     model. With several clients ask who builds and who reads, using `build` and `review`.
     Each answer is a client or `<client>:<model>`. Give the person the trade-off in the question.
   - `needs` is what the option they chose still has to know.

   What is in `project` also takes what they write. `from` is the file that names an option.
   If you know a better one for this project, propose it too and say where you read it.

   Then wait. Without a way to ask here, write the questions and stop: what is recommended is not
   their answer.

3. Show what the answers would write, before writing it. An answer is `<name>=<value>`, a part is
   `<part>=<client>:<model>`, and what an option needs is `<value>.<name>=<text>`. Each command that
   proves a change is its own `check.<name>=<command>`, in quotes, with a short name such as `test`:

   `wl setup --apply <code> <answers> --preview`

   Repeat all of it, with every limit when they chose to work alone. Ask whether to set it, and wait.

4. When they agree, run the same command without `--preview`. It needs their answer after that
   summary, and `wl` looks for it in the session. When it does not find it, nothing is written:
   ask them to run `wl setup` in their own terminal, which asks the same.

5. Offer `wl setup --try`, which proves in a separate worktree that a build works here. If a command
   was wrong, ask for the right one and go back to step 1 with it.
   With `--json`, `tests.read` is how many tests `wl` could name. When it is 0, show some of `lines` and
   offer the ways that the command prints. You can propose the setting for those lines, as in
   `test-format=passed=<line>;failed=<line>`. When they agree, `wl setup --try "<setting>"` keeps it
   only if it reads a test.
   Then show how to plan a first change, with the command that `wl next` prints.

Never choose for the person how much is decided alone, and never ask for a key or a password: when a
tool needs one, name the variable that `wl` says is missing.
