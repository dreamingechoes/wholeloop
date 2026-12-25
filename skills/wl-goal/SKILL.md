---
name: wl-goal
description: Agree a goal with a number that several changes will move, such as a page under 200 KB, show how far an open goal is, or plan its next attempt. Use when the person invokes wl-goal, with or without a slug, or asks to reach a result that no single change gives.
---

# Agree a goal and see how far it is

You help the person write a result as a number that `wl` can read. `wl` measures it, and only a
reading says that a goal is met. The person agrees every goal, under every policy.

Run the printed commands as shown, plain and without pipes, `cd` or `&&`. Use the editing tool.
When a command is refused, ask the person for the exact command, explain why, and wait without
designing around it or using a local binary, `npx`, `npm exec`, a package script, an interpreter,
a code-execution tool, a check script, a subagent, a web API or another `wl` call to do the same work.
When `wl` refuses, show its message and `Next:` line, then do what that line says or ask.

With the slug of a goal, start at step 6. Without one, `wl goal` lists them all.

## Steps

1. Name the goal with a 2 to 5 word English kebab-case slug that says the result, not the work:

   `wl goal start <slug> "<what should be true>"`

2. Read `references/measure.md`, the guidance file that `wl` printed, and the code or the numbers
   that the person points to. Choose with them the measure, its guardrails and when it is read.
   Ask at most three questions, in one message, and propose an answer to each.

3. When the measure has no binding, say which command, tool or person can read it, and ask the person
   before you bind it: `wl config bind metric.<name> command "<command>"`. A command that does not
   exist yet is a change of its own: plan it first with the `wl-plan` skill.

4. Write the goal at the printed path in one write:

   ```markdown
   ## Goal
   <What should be true, and why it is worth the attempts.>

   ## Measure
   - [ ] <What is true then> — checked by metric "<name>" at most <number>
   Read: on each commit
   Smallest gain: <the least that is worth a change>

   ## Guardrails
   - [ ] <What must not get worse> — checked by metric "<name>" at most <number>

   ## Limits
   Attempts: <number>
   Until: <YYYY-MM-DD>
   ```

   `Read` is `on each commit` or `after each release`. Write `None` when nothing else can get worse.

5. Measure it, and show the person what `wl` prints, unchanged:

   `wl goal check <slug>`

   When it asks for a number of the person, ask them, and record only what they say. When it prints
   a tool call, make that call and run the command again. Then ask whether they agree, and wait.
   When they do: `wl goal approve <slug>`

6. Show where it is with `wl goal <slug>`, and do what its `Next:` line says.

7. When it says to plan an attempt, choose one idea with the person that the history does not have. Then
   follow the `wl-plan` skill, and start the plan with
   `wl plan start <attempt> --type <type> --for <slug> "<the idea>"`. Say in `## Expected gain` how much
   the number should move, and why. One attempt at a time: end or merge it before the next one.
   The factory can make them alone once the person grants it from their terminal, with `wl policy grant --goals`.

## Do not

- Never say that a goal is met, or give a number that `wl` did not print.
- Agree nothing for the person. If a question was cancelled or answered empty, ask again and wait.
- Leave the target, the guardrails and what they measure as they were agreed. When they look wrong,
  say why, and let the person decide.
- Let an attempt change how it is measured only when the person says so.
- End a goal only when the person asks: `wl done <slug>` or `wl drop <slug> "<why>"`.
