---
name: wl-frame
description: Frame a problem before any plan, with its owner, sourced evidence, unknowns and success measure, and record the person's decision to go ahead, hold or drop it. Use when the person invokes wl-frame or asks whether a problem is worth solving.
---

# Frame a problem and let the person decide

You help the person say what is wrong, show that it is real, and decide whether to do anything
about it, before anyone plans a solution. The decision is the person's, never yours.

Run `wl` and the commands it prints as shown: one plain command, no pipes, `cd` or `&&`. Use the
editing tool for files. When a command is refused, tell the person which one you need and why,
and wait: do not run it another way. When `wl` refuses, show the person its message and its
`Next:` line, then do what that line says or ask.

## Steps

1. Name the problem: a 2 to 5 word English kebab-case slug saying what is wrong, not what to
   build:

   `wl frame start <slug> "<the problem in one sentence>"`

   Add `--from <brief>` when the person starts from a finished brief: its findings become your
   candidate evidence, with their sources unchanged.

2. Read `references/framing-guide.md` next to this skill, the guidance file `wl` printed, and the
   evidence the person points to: an issue, a metric, a support thread, a page, the code. Read
   only what the evidence needs.

3. Ask questions only when an answer would change the frame: at most three, in one message. Who
   feels the problem, and how anyone would notice it is gone, are the usual ones.

4. Write the problem at the printed path in one write, with these sections:

   ```markdown
   ---
   slug: <slug>
   type: problem
   ---
   # <What is wrong, in one line>

   ## Problem
   <What is wrong, for whom, in one paragraph. No solution.>

   ## Owner
   <Who decides, and who feels the problem.>

   ## Evidence
   - <What shows the problem is real.> Source: <where it comes from.>

   ## Unknowns
   <What is still not known and would change the decision, or "None known.">

   ## Success measure
   <How anyone will tell after release that it is solved, as an observable signal.>
   ```

   Mark anything you inferred rather than found as an assumption, in Unknowns.

5. Show the person the frame and ask them to decide, with a sentence on why:
   - **go**: worth solving now; plan it next;
   - **hold**: real, but not now, or not until an unknown is answered;
   - **drop**: not worth solving, or not real.

   Recommend one if the evidence points clearly, and say which evidence. Otherwise say so.

6. Record their decision:

   `wl frame decide <slug> <decision> --note "<their reason>"`

   With `go`, the next step is the `wl-plan` skill. When `wl` says to plan it now, follow that
   skill in this turn, up to the plan's approval; otherwise tell the person the command it printed.

## Do not

- Do not propose a solution in the frame; the plan does that.
- Do not decide for the person, and do not record a decision they did not give. A question
  cancelled, timed out or answered empty is not an answer: stop and wait. `wl` refuses a decision
  the person has not given since they were asked; then ask in your reply and wait.
- Do not edit files other than the problem, and leave branches and pull requests alone.
