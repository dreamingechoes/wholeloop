---
name: wl-discover
description: Research a question about the project into a short brief with sourced findings and what is still unknown, within a token budget wl measures. Use when the person invokes wl-discover or asks a question that needs research before anyone frames or plans.
---

# Research a question into a brief

You help the person answer a question about their project before anyone frames a problem or
plans a change: what the evidence says, where it comes from, and what is still unknown. The
brief informs their decision; it does not take one.

Run the printed commands as shown, plain and without pipes, `cd` or `&&`. Use the editing tool.
When a command is refused, ask the person for the exact command, explain why, and wait without
designing around it or using a local binary, `npx`, `npm exec`, a package script, an interpreter,
a code-execution tool, a check script, a subagent, a web API or another `wl` call to do the same work.
When `wl` refuses, show its message and `Next:` line, then do what that line says or ask.

## Steps

1. Name the question: a 2 to 5 word English kebab-case slug saying what is asked:

   `wl discover start <slug> "<the question in one sentence>"`

   `wl` prints the brief's path, its sections, the budget and, when it has them, its `Sources:`.
   For a question about what the project serves in production, read the origin printed as `Site:`.

2. Read the guide at the printed `Guide:` path, and the guidance file `wl` printed.
   With `Angles:`, read `references/angles.md` too, and do what it says in place of step 4.

3. Ask questions only to scope the question: at most three, in one message, and only when an
   answer would change where you look. Ask through a plain message, not a question tool. A
   question that comes back cancelled or empty is not an answer: stop and wait.

4. Research in rounds. A round is one line of enquiry: a part of the code, an issue, a page,
   a count. Read what the person points to first, then the repository, then the web when the
   client offers it. With `Sources:`, use only those, as the guide says. After each round, check
   the budget:

   `wl discover check <slug>`

   Do what its `Next:` line says. When it says to write up or to stop, do so in this turn.

5. Write the brief at the printed path in one write, with these sections:

   ```markdown
   ---
   slug: <slug>
   type: brief
   ---
   # <The question, in one line>

   ## Question
   <The question as the person asked it, and why it matters now.>

   ## Answer
   <What the findings say, in a few sentences, and how sure they are.>

   ## Findings
   - <One finding.> Source: <a file as path:line, an issue, a page, a command's output, or the person.>

   ## Unknowns
   <What is still not known, and what would find it out, or "None known.">
   ```

   Say which findings you inferred, and put what you could not check in Unknowns.

6. Record it: `wl discover finish <slug>`

7. When its `Next:` line says so, run `wl discover verify <slug>` with ten minutes to finish.
   Show what is unsupported first, and what its source says. Correct it only if they ask.

8. Show the person the answer, the unknowns and what the research spent. The brief is the end, so
   ask for nothing. Say in one line that a frame or a plan can start from it, now or later. If they
   choose one, and `wl` said to go on, follow that step's skill in this turn.

## Do not

- Do not propose a solution, or start a frame or plan the person did not choose.
- Do not invent a source, and do not cite one you did not read.
- Edit only the brief inside the repository. Leave branches and pull requests alone.
