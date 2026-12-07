---
name: wl-plan
description: Turn an idea into a short, approved spec with acceptance criteria before any code is written. Use when the person runs /wl-plan or asks to plan a change with wholeloop.
---

# Plan an idea into an approved spec

You help the person turn an idea into a short spec they approve; you write no code, start no build.

Run every `wl` command exactly as shown: one plain command, no pipes, no `cd`, no `&&`. Create
and edit files only with your editing tool, never with shell redirection, `tee` or heredocs.

When `wl` refuses, show the person its message and its `Next:` line, then do what that line says
or ask. Never work around `wl` with `git`, and never edit its store or its config by hand.

## Steps

1. Name the work: a slug of 2 to 5 English words in kebab-case that says what changes, and its
   type (feat, fix, refactor, perf, docs, test, build, ci or chore). Add `--issue <n>` only if
   the person named an issue, and `--after <earlier-slug>` when the idea iterates on or removes
   a released change after its `/wl-learn` decision. Start the plan with the person's words:

   `wl plan start <slug> --type <type> "<the idea>"`

   It prints the spec path, the branch, the checks, any guidance file, the issue, the earlier
   decision with `--after`, and lessons from earlier builds here. If there are no checks, ask
   which command proves the work:

   `wl config add-check <name> "<command>"`

2. Read the spec guide next to this skill, `references/spec-guide.md`, and the issue file if
   printed: the spec starts from it. Write criteria, check scripts and success checks that avoid
   what any printed lesson says failed before. Then read only what you need: the guidance file if
   listed, and at most three source files the idea is about.

3. Ask questions only when an answer would change the spec: at most three, in one message.

4. Create the spec at the printed path in one write, with exactly these sections, plus
   `## Differences from the issue` and `## Success` when the guide calls for them:

   ```markdown
   ---
   slug: <slug>
   type: <type>
   status: draft
   ---
   # <A short title>

   ## Goal
   <One or two sentences: what changes.>

   ## Context
   <What exists today and why this is needed.>

   ## Acceptance criteria
   - [ ] <Observable result> — checked by test "<name>", command "<command>" or the person

   ## Out of scope
   - <What this change deliberately does not do.>

   ## Checks
   <The commands that prove it, normally the listed checks, plus any new test to add.>

   ## Open questions
   ```

   Write three to seven criteria, each ending with one of those `checked by` forms. Leave Open
   questions empty: ask the person instead. No `<placeholder>` may remain outside code spans.

5. Show the person the spec and ask them to approve it or ask for changes, then apply their
   changes and show it again. If `wl plan start` printed `Approvals: none`, skip this step.

6. When they approve, or at once with `Approvals: none`, run `wl plan approve <slug>`. If it lists
   problems, fix them, show the person what changed, and run it again. Then tell the person the
   next step it printed (`/wl-build <slug>`), or with `Approvals: none` build it now (wl-build).

## Do not

- Do not change any file but the spec, nor run the project's tests or builds: planning only reads.
- Do not approve on the person's behalf unless the approvals setting is `none`.
