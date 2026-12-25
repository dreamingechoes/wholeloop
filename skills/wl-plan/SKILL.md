---
name: wl-plan
description: Turn an idea into a short, approved spec with acceptance criteria before any code is written. Use when the person invokes wl-plan or asks to plan a change with wholeloop.
---

# Plan an idea into an approved spec

Run the printed commands as shown, plain and without pipes, `cd` or `&&`. Use the editing tool.
When a command is refused, ask the person for the exact command, explain why, and wait without
designing around it or using a local binary, `npx`, `npm exec`, a package script, an interpreter,
a code-execution tool, a check script, a subagent, a web API or another `wl` call to do the same work.
When `wl` refuses, show its message and `Next:` line and follow it or ask. Never work around `wl` with `git`, or edit its store or config by hand.

## Steps

1. If a headless turn already reserved the plan, read its tracker snapshot and continue at step 2. Otherwise name the work: a 2 to 5 word English kebab-case slug saying what changes, and its type (feat,
   fix, refactor, perf, docs, test, build, ci or chore). Add `--issue <n>` if the person named one,
   `--from <name>` for a framed problem decided go or a finished brief, `--after <slug>` after a `wl-learn` iterate
   or remove, `--after <slug> --error <id>` for a fix of an error that the person chose, `--lesson <id>` to adopt a lesson in its owning file, `--for <goal>` for an attempt of a goal, or `--in <initiative>` for a
   slice. When the idea needs more than one change, read `references/initiative-guide.md` and complete the initiative's PRD skeleton. Read `references/scopes-guide.md` only when parts of it should be released and measured apart:

   `wl plan start <slug> --type <type> "<the idea>"`

   Show the person the recorded issue, slice, earlier decision and impact, or adopted lesson
   that `wl` prints. Name lessons from earlier builds once, by key and in one line each, such as `first-attempt-criteria: run each criterion command while implementing`. With no checks, ask what proves the work:

   `wl config add-check <name> "<command>"`

2. Read the guide at the printed `Guide:` path, and the issue file if printed: the spec
   starts from it. When `wl` prints `App:`, also read `references/app-criteria.md`. Read `Rules:` in order, including its named skills and knowledge files before writing. Follow the marked source when rules disagree. Put the printed lesson file in `## Context`. Follow Visible changes. Read at
   most three source files, except to trace a value a criterion depends on through every function from where it is read to where it is shown. Mark untraced claims as assumptions for the build to check first. Then run `wl plan check <slug>` and do what its `Next:` line says: it measures what planning spent against its budget.

3. Ask questions only when an answer would change the spec: at most three, in one plain message. A question cancelled, timed out or answered empty is not an answer: stop and wait. After the answers, run `wl plan check <slug>`, write the spec at once, then run the check again so it measures the write. Read nothing more unless a criterion needs it.

4. Create the spec at the printed path in one write, with these sections, plus `## Differences
   from the issue` when the guide calls for it. Drop `## Success` only where the guide allows. When `wl` prints `Template:`, read that file, keep the front matter below and write its sections in its order instead, following its comments without copying them; answer the ones it adds, or write `N/A — <reason>`:
   Use `Site:` for Success commands when set. Name manual checks so the person can record them with `wl confirm`. Name metric targets such as `up 20%`; if a point is unbound, show the person any match from `wl config detect`.

   ```markdown
   ---
   slug: <slug>
   type: <type>
   status: draft
   difficulty: <easy, normal or hard, as the guide says>
   ---
   # <A short title>

   ## Goal
   <One or two sentences: what changes.>

   ## Context
   <What exists today and why this is needed.>

   ## Acceptance criteria
   - [ ] <Observable result> — checked by test "<name>", command "<command>" or the person

   ## Success
   - [ ] <How to tell after release that it worked> — checked by command "<command>" or the person

   ## Out of scope
   - <What this change deliberately does not do.>

   ## Checks
   <The commands that prove it, normally the listed checks, plus any new test to add.>

   ## Open questions
   ```

   Write three to seven criteria, each ending with one of those checks. Leave Open questions empty: ask the person instead. No `<placeholder>` may remain outside code spans.

5. When the `Next:` line of a check names `wl plan review`, run it and do what it prints before asking: correct the spec for each finding that is right, and never answer yourself a question that it leaves for the person.
   Once `wl plan check` passes, ask for approval briefly: the path, its assumptions and open questions, any criterion
   to look at, and the decisions they did not take. Say the printed difficulty and model. Point to the spec for its Goal and criteria, without repeating them; apply what they ask and show what changed (skip with `Approvals: none`).

6. When they approve, or at once with `Approvals: none`, run `wl plan approve <slug>`. If it lists
   problems, fix them, run `wl plan check <slug>` again and get approval on the changed file. In a headless turn stop at the plan. Otherwise follow `Next:` when it says `now` or `in this turn`, or with `Approvals: none`.
   Otherwise the person can stop here: say the next step it printed, without asking for it.

Edit only the spec or PRD inside the repository. Leave tests and builds to the build step.
Use `--by policy` only when `wl policy show` covers spec approval. Otherwise use the recorded approvals level and ask the person where it requires their answer. A PRD always needs the person.
