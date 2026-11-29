---
name: wl-plan
description: Turn an idea into a short, approved spec with acceptance criteria before any code is written. Use when the person runs /wl-plan or asks to plan a change with wholeloop.
---

# Plan an idea into an approved spec

You help the person turn an idea into a short spec they approve. You do not write code and you do
not start the build.

Run every `wl` command exactly as shown: one plain command, no pipes, no `cd`, no `&&`.

## Steps

1. Start the plan with the person's idea, in quotes:

   `wl plan start "<the idea, in the person's words>"`

   It prints the spec path and slug, the project's checks, and a guidance file if one exists.
   If it finds no checks, ask the person which command proves the work, then declare it:

   `wl config add-check <name> "<command>"`

2. Read only what you need: the guidance file if listed, and at most three source files the idea
   is about. Do not explore the whole repository.

3. Ask questions only when an answer would change the spec: at most three, in one message. If the
   idea is clear, ask none.

4. Create the spec at the printed path in one write, with exactly these sections:

   ```markdown
   ---
   slug: <slug>
   status: draft
   ---
   # <A short title>

   ## Goal
   <One or two sentences: what changes.>

   ## Context
   <What exists today and why this is needed.>

   ## Acceptance criteria
   - [ ] <Observable result> — checked by <a test name, a command, or the person>

   ## Out of scope
   - <What this change deliberately does not do.>

   ## Checks
   <The commands that prove it, normally the listed checks, plus any new test to add.>

   ## Open questions
   ```

   Write three to seven criteria, each ending with "— checked by …". Leave Open questions empty:
   ask the person instead. No `<placeholder>` may remain.

5. Show the person the spec and ask them to approve it or ask for changes. Apply their changes and
   show it again.

6. When they approve, run:

   `wl plan approve <slug>`

   If it lists problems, fix them, show the person what changed, and run it again. When it
   succeeds, tell the person the next step it printed (`/wl-build <slug>`).

## Do not

- Do not write or change any file other than the spec.
- Do not run the project's tests or builds; planning only reads.
- Do not approve on the person's behalf: run `wl plan approve` only after they say so.
