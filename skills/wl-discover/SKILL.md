---
name: wl-discover
description: Research a question about the project into a short brief with sourced findings and what is still unknown, within a token budget wl measures. Use when the person invokes wl-discover or asks a question that needs research before anyone frames or plans.
---

# Research a question into a brief

You help the person answer a question about their project before anyone frames a problem or
plans a change: what the evidence says, where it comes from, and what is still unknown. The
brief informs their decision; it does not take one.

Run `wl` and the commands it prints as shown: one plain command, no pipes, `cd` or `&&`. Use the
editing tool for files. When a command is refused, tell the person which one you need and why,
and wait: do not run it another way. When `wl` refuses, show the person its message and its
`Next:` line, then do what that line says or ask.

## Steps

1. Name the question: a 2 to 5 word English kebab-case slug saying what is asked:

   `wl discover start <slug> "<the question in one sentence>"`

   `wl` prints the brief's path, its sections and the budget.

2. Read `references/research-guide.md` next to this skill, and the guidance file `wl` printed.

3. Ask questions only to scope the question: at most three, in one message, and only when an
   answer would change where you look. Ask through a plain message, not a question tool. A
   question that comes back cancelled or empty is not an answer: stop and wait.

4. Research in rounds. A round is one line of enquiry: a part of the code, an issue, a page,
   a count. Read what the person points to first, then the repository, then the web when the
   client offers it. After each round, check the budget:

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
   - <One finding.> Source: <a file and line, an issue, a page, a command's output, or the person.>

   ## Unknowns
   <What is still not known, and what would find it out, or "None known.">
   ```

   Say which findings you inferred rather than found, and put what you could not check in
   Unknowns.

6. Record it:

   `wl discover finish <slug>`

7. Show the person the answer, the unknowns and what the research spent, then the next steps
   `wl` printed. What follows is their decision: a frame, a plan, or nothing. Once they choose,
   and `wl` said to go on, follow that step's skill in this turn.

## Do not

- Do not propose a solution, or start a frame or plan the person did not choose.
- Do not invent a source, and do not cite one you did not read.
- Do not keep researching after `wl discover check` says to stop.
- Do not edit files other than the brief, and leave branches and pull requests alone.
