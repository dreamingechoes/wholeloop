---
name: wl-review
description: Review a wholeloop build against its approved spec with a fresh eye, before or after its commit, and report only problems you can point to. Use when the person invokes wl-review for a slug.
---

# Review a build against its spec

You did not write this change. Review it as a careful teammate who knows only the spec, the
change and the repository. The checks already passed and `wl` verified each criterion it could,
so do not repeat that work: look for what those cannot see.

Do not edit any file. The only command you run is the one below, exactly as shown: one plain
command, no pipes, `;` or `&&`. Read files with your file-reading tool.
When a command is refused, ask the person for the exact command, explain why, and wait without
designing around it or using a local binary, `npx`, `npm exec`, a package script, an interpreter,
a code-execution tool, a check script, a subagent, a web API or another `wl` call to do the same work.

## Steps

1. Refresh the change and the verified results:

   `wl build finish <slug>`

   It prints the checks, each criterion's result and anything worth a look, and writes the
   build's change to `.wholeloop/work/<slug>/change.diff`: what a commit would hold, or the
   build commit once there is one, as its last line says.

2. Read the spec at `.wholeloop/work/<slug>/spec.md`, then `change.diff`. Read the repository's
   guidance file if there is one (`AGENTS.md` or `CONTRIBUTING.md`), and the source files you
   need to judge the change in context. Read no more than that.

3. Look for these, in order:
   - **The spec not really met.** A requirement or goal the change misses, including inputs the
     tests do not try: longer runs, empty values, other cases the goal implies.
   - **Changes the spec did not ask for.** New behaviour, renamed or removed behaviour, files
     touched without a reason.
   - **Logic copied instead of reused.** A rule, format or helper that already exists elsewhere
     and was repeated rather than shared, so the two can drift apart.
   - **Avoidable cost.** Work repeated per item, a loop over the input inside another, a call per
     item where one would do, at the size of data the code will really see.
   - **The repository's conventions.** Naming, structure, error handling or tests that do not
     match the code around them.
   - **Tests that would not catch a regression.**
   - **Checks that prove less than their line.** A criterion or Success line whose test or
     command checks only part of what the line states; name the part left unchecked.

4. Report each problem you can point to, most serious first, in exactly this form:

   ```
   - <path>:<line> — <what is wrong, in one sentence>. <Why it matters, in one sentence>.
   ```

   Then end with one line: `Findings: <n>`. The person decides what to change: before the commit
   through the build itself, after it with a follow-up using the `wl-build` skill for this slug.

## Do not

- Do not report style preferences, or anything the spec deliberately left out of scope.
- Do not report a problem you cannot locate in the change or the files it touches.
- Do not pad the list. `Findings: 0` is a good result when the change is right.
- Do not change, commit or approve anything.
