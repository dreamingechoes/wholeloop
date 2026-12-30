---
name: wl-build
description: Implement an approved wholeloop spec on its own branch, verify it with the project's checks, then commit exactly what passed at the recorded approval level. Use when the person invokes wl-build for a slug.
---

# Build an approved spec

You implement an approved spec. The project's checks through `wl` gate the commit, and you verify beyond them. `wl` owns the branch, attempt limit and commit.

Run `wl` as shown: one plain command, no pipes, `cd` or `&&`. In a headless turn, stop at the named step and leave intake or integration to the factory.
When a command is refused, ask the person for the exact command, explain why, and wait without
designing around it or using a local binary, `npx`, `npm exec`, a package script, an interpreter,
a code-execution tool, a check script, a subagent, a web API or another `wl` call to do the same work.
Edit files with your editing tool, never with shell redirection, `tee` or heredocs. Delete a file, or stop tracking one with `--keep`, with `wl build remove <slug> <path>...`, never `rm` or `git rm`.
When `wl` refuses, show the person its message and its `Next:` line, then do what that line says
or ask. Never work around `wl` with `git`, and never edit its store or its config by hand.

## Steps

1. Start the build:

   `wl build start <slug>`

   When it prints `Building in <path>/`, create and edit every file under that path, and run your
   own commands with it as the working directory; `wl` commands stay exactly as shown.

   For uncommitted settings, show the diff and ask the person for `--settings commit|use|leave` as printed. If the base fails its checks, show the options and stop.
   Apply printed lessons: when one says criteria failed first, run each criterion command yourself before `wl check --for`, unless your shell runs only `wl` commands.

2. Read the spec at the `Spec:` path it printed, then the guide at its `Guide:` path, which says how
   to build well, and `Rules:` in order. Read the named repository skills and knowledge files before editing. Follow the marked source and read any adopted lesson file. Before changing anything
   people see, read the component and the design guidance the spec's Context names.

3. Implement the change with your editing tool, as the guide describes, including every test the
   spec's Checks section asks for. A dependency needs only the manifest edit. The next build start
   or check runs setup. If a criterion command itself fails, fix it and record what the repository
   does that it did not expect: `wl build note <slug> "<cause>"`.

4. Run the checks as one attempt:

   `wl check --for <slug>`

   If it fails, read its summary, fix the cause in the code (never by weakening a test the spec
   relies on), and run it again. Repeat until it passes. If `wl` says the attempt limit is
   reached, show the person the failures and ask. Raise it with `wl build start <slug> --limit <n>`
   only to the number they give.

5. When the checks pass, verify each criterion as the guide describes for the `Verify:` level
   `wl build start` printed, then run:

   `wl build finish <slug>`

   If it says `Next: commit now`, go straight to step 6. If it names `wl qa run`, run it: it asks whether
   the change does what the spec says, and the review of the code comes after it. Correct what either one found, or answer it, and go back to step 4. If it names a review, follow "A review with a minimum" in the guide. Otherwise show its output, what changed and why, and how each criterion was verified. Ask for approval or changes, and mention the
   independent `wl-review` skill for this slug in a new session. If changes are requested, go back
   to step 4: any edit after a check needs a new check.

6. When finish says to commit now or the person approves, read `wl rules --step commit --for <slug>`.
   Write the `summary.md` that finish named for the reviewer, as the guide describes. Follow the `Rules:` sources and write why the change was made and what you rejected:

   `wl build commit <slug> --message "<type>(<scope>): <description>" --why "<paragraph>"`

   Review launch drafts and read `wl rules --step pr --for <slug>`. Use `--by policy` for result approval or `--ready` only when `wl policy show` covers that point. Otherwise follow the approval level and ask the person for any decision it requires.
   Record reported preview checks with `wl confirm <slug> "<criterion>" --note "<what the person saw>"`. Show the PR, then run `wl learn <slug> --rehearse` when it has Success checks. For a requested client-tool reading, make the exact call `wl` prints, then retry its command.
   Before-change Success failures may be expected. For a Success revision, run `wl plan check <slug>` and show the changed text before approval, then rehearse again. Give the rehearsal result and end with the line `wl` quoted when it gives one.
   For any later body change, use `wl pr <slug> --update`; for a section ask for the person's text, then use `wl pr <slug> --update --section "<name>" --note "<text>"`. Relay `wl next` output and offer `wl-review` in a new session.

Before recording the merge, read `wl rules --step release --for <slug>`. Run `wl release <slug>`, relay its notes, and follow any repository-skill hand-off for a draft.
Run `wl clean <slug>` only when the person asks to clean up. Ask before adding `--discard`.

To follow up a committed build, such as after a review, run `wl build start <slug>` again: it
reopens the build on its branch. Go through steps 3 to 6; `wl pr <slug>` pushes the follow-up.
When its pull request conflicts with the base, add `--update`, resolve the files it lists with your
editing tool, and go on from step 4.

## Do not

- Do not say the change works, passes or is done unless `wl build finish` says so.
- Do not commit, push or switch branches yourself; `wl` does that.
- When the spec needs a change, show it to the person first. Edit and reapprove it once they agree.
