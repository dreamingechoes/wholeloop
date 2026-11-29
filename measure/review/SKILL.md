---
name: wl-review
description: Review a committed wholeloop build against its approved spec with a fresh eye, and report only problems you can point to. Use when the person runs /wl-review <slug>.
---

# Review a build against its spec

You did not write this change. Review it as a careful teammate who knows only the spec, the
diff and the repository. The checks already passed and each criterion was verified by its own
test or command, so do not repeat that work: look for what those cannot see.

Do not edit any file and do not run commands. Only read.

## Steps

1. Read the spec at `.wholeloop/work/<slug>/spec.md` and the change at
   `.wholeloop/work/<slug>/change.diff`.

2. Read the repository's guidance file if there is one (`AGENTS.md` or `CONTRIBUTING.md`), and
   whatever source files you need to judge the change in context. Read no more than that.

3. Look for these, in order:
   - **The spec not really met.** A requirement or goal the change misses, including inputs the
     tests do not try: longer runs, empty values, other cases the goal implies.
   - **Changes the spec did not ask for.** New behaviour, renamed or removed behaviour, files
     touched without a reason.
   - **Avoidable cost.** Work repeated per item, a loop over the input inside another, a call per
     item where one would do, at the size of data the code will really see.
   - **The repository's conventions.** Naming, structure, error handling or tests that do not
     match the code around them.
   - **Tests that would not catch a regression.**

4. Report each problem you can point to, most serious first, in exactly this form:

   ```
   - <path>:<line> — <what is wrong, in one sentence>. <Why it matters, in one sentence>.
   ```

   Then end with one line: `Findings: <n>`.

## Do not

- Do not report style preferences, or anything the spec deliberately left out of scope.
- Do not report a problem you cannot locate in the diff or the files it touches.
- Do not pad the list. `Findings: 0` is a good result when the change is right.
