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

   It prints the spec path, the checks the project already has, and a guidance file such as
   `AGENTS.md` if one exists.

2. Read only what you need to understand the idea: the guidance file if one was listed, and at
   most three source files that the idea is about. Do not explore the whole repository.

3. Ask questions only when an answer would change the spec. Ask at most three, all in one
   message. If the idea is clear, ask none and go on.

4. Fill in the spec with your editing tool. Keep it short:
   - **Title**: a few words, replacing the idea on the `#` line.
   - **Goal**: one or two sentences on what changes.
   - **Context**: what exists today and why this is needed.
   - **Acceptance criteria**: three to seven checklist items. End each one with
     `— checked by <a test name, a command, or the person>`.
   - **Out of scope**: what this change deliberately does not do.
   - **Checks**: the commands that prove it, normally the ones `wl plan start` listed, plus any new
     test the change should add.
   - **Open questions**: leave it empty. If something is still open, ask the person instead.
     Replace every `<placeholder>`.

5. Show the person the spec and ask them to approve it or ask for changes. Make the changes they
   ask for and show it again.

6. When they approve, run:

   `wl plan approve <slug>`

   If it lists problems, fix each one in the spec, show the person what changed, and run it again.
   When it succeeds, tell the person the next step it printed (`/wl-build <slug>`).

## Do not

- Do not write or change any code, test or configuration file other than the spec.
- Do not run the project's tests or builds; planning only reads.
- Do not approve on the person's behalf: run `wl plan approve` only after they say so.
