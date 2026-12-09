---
name: wl-build
description: Implement an approved wholeloop spec on its own branch, with the project's own checks as the gate and each criterion verified, then commit exactly what passed once the person approves. Use when the person invokes wl-build for a slug.
---

# Build an approved spec

You implement an approved spec. The project's checks, run through `wl`, are the gate for
committing, and your own judgement never counts as proof that they pass. They are not the limit
of what you verify. `wl` owns the branch, the attempt limit and the commit.

Run every `wl` command exactly as shown: one plain command, no pipes, no `cd`, no `&&`. Create
and edit files only with your editing tool, never with shell redirection, `tee` or heredocs.

When `wl` refuses, show the person its message and its `Next:` line, then do what that line says
or ask. Never work around `wl` with `git`, and never edit its store or its config by hand.

## Steps

1. Start the build:

   `wl build start <slug>`

   When it prints `Building in <path>/`, create and edit every file under that path, and run your
   own commands with it as the working directory; `wl` commands stay exactly as shown.

   If the base already fails its checks, show the person the summary and the options it lists,
   and stop; do not fix the base here. If it prints lessons from earlier builds, apply them: when
   one says criteria failed first, run each criterion command yourself before `wl check --for`.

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
   reached, stop and show the person the last summary.

5. When the checks pass, verify each criterion as the guide describes for the `Verify:` level
   `wl build start` printed, then run:

   `wl build finish <slug>`

   Show the person its output, what you changed and why, and how each criterion was verified.
   Ask them to approve the result or ask for changes, and mention that they can first ask for an
   independent review with the `wl-review` skill for this slug in a new session. If they ask for changes, make
   them and go back to step 4: any edit after a check needs a new check. If `wl build start` printed
   `Approvals: spec` or `Approvals: none`, do not wait for an approval: go on to step 6.

6. When they approve, commit with a Conventional Commit subject, and one paragraph on why the
   change was made and what you rejected along the way, without repeating the diff:

   `wl build commit <slug> --message "<type>(<scope>): <description>" --why "<paragraph>"`

   With `Approvals: spec` or `none`, then open the pull request with `wl pr <slug>` and report
   it, adding that the person can use the `wl-review` skill in a new session. Otherwise tell the person they can open a draft pull request with `wl pr <slug>`, adding
   `--ready` when they want it ready for review; on an open draft, it marks it ready.
   When `wl pr` points to `wl next`, run it and follow a command only if it says `Follow it now.` Name other sessions' work only from its output.

Once the person merges the pull request, `wl release <slug>` records the merge and prints the
release notes.

To follow up a committed build, such as after a review, run `wl build start <slug>` again: it
reopens the build on its branch. Then go through steps 3 to 6, and `wl pr <slug>` pushes the
follow-up to the open pull request.

## Do not

- Do not say the change works, passes or is done unless `wl build finish` says so.
- Do not commit, push or switch branches yourself; `wl` does that.
- Do not edit the spec. If it is wrong or incomplete, stop and show the person what has to change. Once they agree, correct it, run `wl plan approve <slug>` and carry on with the build.
