---
name: wl-frame
description: Frame a problem before any plan, with its owner, sourced evidence, unknowns and success measure, and record the person's decision to go ahead, hold or drop it. Use when the person invokes wl-frame or asks whether a problem is worth solving.
---

# Frame a problem and let the person decide

You help the person say what is wrong, show that it is real, and decide whether to solve it, before
anyone plans a solution. The decision stays with the person under every policy.

Run the printed commands as shown, plain and without pipes, `cd` or `&&`. Use the editing tool.
When a command is refused, ask the person for the exact command, explain why, and wait without
designing around it or using a local binary, `npx`, `npm exec`, a package script, an interpreter,
a code-execution tool, a check script, a subagent, a web API or another `wl` call to do the same work.
When `wl` refuses, show its message and `Next:` line, then do what that line says or ask.

## Steps

1. Name the problem: a 2 to 5 word English kebab-case slug saying what is wrong, not what to
   build:

   `wl frame start <slug> "<the problem in one sentence>"`

   Add `--from <brief>` when they start from a finished brief: its findings, with their sources
   unchanged, become your candidate evidence.

2. Read `references/framing-guide.md` next to this skill, the guidance file `wl` printed, and the
   evidence the person points to: an issue, a metric, a support thread, a page, the code.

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
   When `wl` told you to ask for the case against it, run that first and show it unchanged.

6. Record their decision:

   `wl frame decide <slug> <decision> --note "<their reason>"`

   With `go`, the next step is the `wl-plan` skill. When `wl` says to plan it now, follow that
   skill in this turn, up to the plan's approval; otherwise tell the person the command it printed.

## Do not

- Do not propose a solution in the frame; the plan does that.
- Record only the person's decision. If the question was cancelled, timed out or answered empty, wait.
  If `wl` refuses because they have not answered since being asked, ask in your reply and wait.
- Edit only the problem inside the repository. Leave branches and pull requests alone.
