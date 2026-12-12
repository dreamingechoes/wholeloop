---
name: wl-build
description: Implement an approved wholeloop spec on its own branch, verify it with the project's checks, then commit exactly what passed at the recorded approval level. Use when the person invokes wl-build for a slug.
---

# Build an approved spec

You implement an approved spec. The project's checks, run through `wl`, are the gate for committing,
never your judgement, and not the limit of what you verify. `wl` owns the branch, the attempt limit and the commit.

Run `wl` and the commands it prints as shown: one plain command, no pipes, `cd` or `&&`.
When a command is refused, tell the person which one you need and why, and wait for them. Never
run it another way: not by its local binary, `npx`, `npm exec`, a package script or an interpreter, nor in a check script, a subagent or a `wl` call.
Edit files with your editing tool, never with shell redirection, `tee` or heredocs. Delete a file, or stop tracking one with `--keep`, with `wl build remove <slug> <path>...`, never `rm` or `git rm`.
When `wl` refuses, show the person its message and its `Next:` line, then do what that line says
or ask. Never work around `wl` with `git`, and never edit its store or its config by hand.

## Steps

1. Start the build:

   `wl build start <slug>`

   When it prints `Building in <path>/`, create and edit every file under that path, and run your
   own commands with it as the working directory; `wl` commands stay exactly as shown.

   If the base already fails its checks, show the person the summary and the options it lists, and stop.
   Apply printed lessons: when one says criteria failed first, run each criterion command yourself before `wl check --for`.

2. Read the spec at `.wholeloop/work/<slug>/spec.md`, then the build guide next to this skill,
   `references/build-guide.md`, then only the files the change needs. Before changing anything
   people see, read the component and the design guidance the spec's Context names.

3. Implement the change with your editing tool, as the guide describes, including every test the
   spec's Checks section asks for. When a criterion command or a script you wrote fails because of
   the command itself, not the change, fix it and record what the repository does that it did not
   expect, in one line: `wl build note <slug> "<cause>"`.

4. Run the checks as one attempt:

   `wl check --for <slug>`

   If it fails, read its summary, fix the cause in the code (never by weakening a test the spec
   relies on), and run it again. Repeat until it passes. If `wl` says the attempt limit is
   reached, show the person the failures and ask. Raise it with `wl build start <slug> --limit <n>`
   only to the number they give.

5. When the checks pass, verify each criterion as the guide describes for the `Verify:` level
   `wl build start` printed, then run:

   `wl build finish <slug>`

   If it says `Next: commit now`, go straight to step 6. Otherwise show its output, what changed
   and why, and how each criterion was verified. Ask for approval or changes, and mention the
   independent `wl-review` skill for this slug in a new session. If changes are requested, go back
   to step 4: any edit after a check needs a new check.

6. When finish says to commit now or the person approves, use a Conventional Commit subject and one paragraph on why the
   change was made and what you rejected along the way, without repeating the diff:

   `wl build commit <slug> --message "<type>(<scope>): <description>" --why "<paragraph>"`

   With `Approvals: spec` or `none`, run `wl pr <slug>`. Otherwise offer it, with `--ready` if asked.
   After `wl pr`, show the PR. If the spec has Success checks, run `wl learn <slug> --rehearse`.
   Let it wait. Show failed spec lines, then after approval edit, run `wl plan approve <slug>` and rehearse again. End by telling the person the rehearsal's result: rehearsed and passed, rehearsed and failed, or not rehearsed, ending your reply with the line `wl` quoted.
   Relay any `wl next` output that `wl pr` points to, and offer `wl-review` in a new session.

Once the person merges the pull request, `wl release <slug>` records the merge and prints the notes. Pass on all cleanup commands and its `Next:` line. Leave production checks to learn.
Run `wl clean <slug>` only when the person asks to clean up. Ask before adding `--discard`.

To follow up a committed build, such as after a review, run `wl build start <slug>` again: it
reopens the build on its branch. Go through steps 3 to 6; `wl pr <slug>` pushes the follow-up.
When its pull request conflicts with the base, add `--update`, resolve the files it lists with your
editing tool, and go on from step 4.

## Do not

- Do not say the change works, passes or is done unless `wl build finish` says so.
- Do not commit, push or switch branches yourself; `wl` does that.
- When the spec needs a change, show it to the person first. Edit and reapprove it once they agree.
