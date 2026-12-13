---
name: wl-learn
description: After a wholeloop change is released, check whether it did what its spec said and record the person's decision; without a slug, show the lessons recurring across recorded runs. Use when the person invokes wl-learn.
---

# Learn from a released change

You help the person judge a change that is already merged and released. `wl` runs the checks the
spec's Success section names and records the person's decision, which is never yours.

Run `wl` and the commands it prints as shown: one plain command, no pipes, `cd` or `&&`.
Do not edit files.
When a command is refused, ask the person for the exact command, explain why, and wait without
designing around it or using a local binary, `npx`, `npm exec`, a package script, an interpreter,
a code-execution tool, a check script, a subagent, a web API or another `wl` call to do the same work.
When `wl` refuses, show its message and `Next:` line, then do what that line says or ask.

## Steps

1. Check what the spec said success would look like:

   `wl learn <slug>`

   Follow the printed checkpoint date and wait when it is early. Make any exact client-tool call it prints, then retry. It lists checks for the
   person, or says that there are none. For a slice, report its initiative's progress from the
   slice and merged count `wl learn` prints. When release directs learn in this turn, start it so it can wait for deployment.

2. Show the person the results. For each check that is theirs, say what to look at, in the
   words the spec used and record their check with `wl confirm <slug> "<criterion>" --note "<what the person saw>"`. Treat reviewer confirmations as reviewed. Show metric baselines, current values
   and evidence labels, or the complete checkpoint impact table. Relay any invalid event's run and line from `wl status`.

3. Ask the person to decide and say why. Offer **continue** when another checkpoint is scheduled:
   - **keep**: the change did what it was meant to;
   - **iterate**: it helped but not enough, or in the wrong way;
   - **remove**: it did not help, or made things worse.

   Recommend one if the evidence points clearly, and say which evidence. Otherwise say that it
   does not point clearly.

4. Record their decision:

   `wl learn <slug> --decision <decision> --note "<their reason>"`

   Use a printed choice the person gave: a cancelled or empty answer is not a decision. `wl` refuses a decision the person has not given since they were asked; then ask in your reply and wait.

   When it prints `Next: wl next, and follow it now.`, run `wl next`. Whenever `wl next` prints
   `Follow it now.`, do what its first command names in this turn, such as planning the next slice
   with wl-plan up to its approval, without asking first. When it lists more slices, each can run
   in its own session: tell the person their commands rather than starting them too. When it
   lists other sessions' work, leave it there and name it only as `wl next` printed it.

   On the last slice, follow the rollout step when `wl` records the slice as done. At a checkpoint, show the next date on continue and the flag-removal proposal on keep; make requested tracker calls and retry.
   If learn prints `Next: plan it now with`, follow the named plan skill in this turn, up to its
   approval. Carry the earlier impact and reason into the plan linked by `--after <slug>`.

## Without a slug: lessons from the work

When the person invokes `wl-learn` without a slug, read the patterns across their recorded runs:

`wl lessons`

Show each lesson with its evidence and its suggestion, and ask which, if any, they want to act
on. For each one they choose, say the command or the change it needs, such as a setting or a
check to declare, and let them decide. Apply nothing yourself.

When a lesson is about something the repository always does, the fix is a line in its guidance:
the guidance file `wl plan start` reports, or `AGENTS.md` when there is none. The line states
what the repository does that the work did not expect, such as "prices are stored in cents", not
the lesson's suggestion, which the process already follows. If the lesson's evidence and the
builds' notes do not say it, ask the person in one question before proposing anything. Propose
the exact line and the file. If the person agrees, the next step is a plan that adopts the lesson, named by
the id in brackets after its builds: use the `wl-plan` skill with `--lesson <id>`, which records the lesson
and its evidence, and makes the change reviewable and reversible like any other.

## Do not

- Run `wl drop <slug> "<reason>"` only when asked to drop unmerged work. Relay its cleanup commands.
- Run `wl clean <slug>` only when the person asks to clean up. Ask before adding `--discard`.
- Do not decide for the person, and do not record a decision they did not give.
- Otherwise leave files, branches and pull requests alone.
