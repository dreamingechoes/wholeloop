# Building a change that holds

The checks decide whether a change may be committed. They do not decide whether it fits the
codebase, whether its tests would catch a regression, or whether each criterion really holds.
This guide covers that part. Read it after the spec and before the first edit.

## The repository comes first

Read the repository's guidance file if `wl plan start` listed one, and the code next to the
change. Match its idiom, naming, structure, error handling and comment density. Code that reads
as if it was always there beats code that is merely correct. Where this guide and the repository
disagree, the repository wins.

## Reuse before repeating

Before writing logic, look for where it already exists: a rounding rule, a format, a parser, a
helper. When two places need the same rule, move it to one place they both use, rather than
copying it with a comment saying it is the same. Two copies drift; one cannot.

Do not reach for a new dependency when the platform or the project already does the job. If one
is truly needed, say why in the `--why` paragraph.

## The smallest change

- Change what the spec asks for, and what reuse requires. Nothing else.
- No refactoring of unrelated code, no renames for taste, no formatting of untouched lines.
- Files the spec says must stay unchanged stay unchanged.
- If the spec cannot be met without going further, stop and tell the person.

## Tests that mean something

- One test for each new behaviour, and one for each error case the spec names.
- Write a test so it fails without the change. Existing tests that pass on both trees
  guard behaviour to keep; at least one test-backed fix or feature criterion needs sensitive proof.
- Use the test names the spec gives in its `checked by test` forms, exactly. Where a test is a
  function, write the same words in its form, as in `test_trims_the_ends` for "trims the ends".
- Never weaken, skip or delete a test to make a check pass. If a test the spec relies on is
  wrong, stop and tell the person.
- Follow the project's test style: its runner, its fixtures, real files over mocks where it does.

## Verify beyond the checks

Passing checks are the gate, not the end. `wl check --for` also verifies each criterion and
prints one line per criterion:

- **`checked by test`**: `wl` confirms the test ran under that name and passed. A missing or
  skipped test fails the attempt.
- **`checked by command`**: `wl` runs the command itself; do not run it yourself.
- **`checked by app command`**: `wl` starts the app from the worktree and runs the command
  against it; do not start the app yourself. A `not run` result says why, such as an app that
  did not answer in time: fix the cause when it is in the change.
- **`checked by the person`**: how far you look first depends on the `Verify:` level that
  `wl build start` printed, which the repository sets:
  - **`criteria`**: do not check these yourself. Tell the person which criteria are theirs.
  - **`standard`**, the default: build or run the project when a criterion shows up only there,
    and check what that output shows. Do not open a browser.
  - **`thorough`**: as `standard`, and for a visual change also look at the result at the widths
    and themes the criterion names, with a browser tool when one is available.

  Whatever the level, say what you checked and what is left to the person.

A criterion marked `?` could not be verified, for example because the checks do not print test
names. Tell the person which ones, so they know what is left to them.

When the spec names a script as `.wholeloop/work/<slug>/<file>`, write it next to the spec, in the
folder of the `Spec:` path, before the attempt. That folder is never committed, so the script verifies the change without becoming
part of it.

Temporary files you need to verify something, such as a sample post, a fixture or a data file,
go in that same folder, never in the project's own folders. When the project only reads them
from its own folders, say what you would need instead of writing there. If you wrote one there
anyway, tell the person before the next attempt, and remove it.

Run each command on its own: one command per call, without chains, pipes or redirection, so
each stays readable and within the permissions the person granted.

## A review with a minimum

`wl build finish` says when the build needs a review before its commit. `wl` starts the reviewers,
counts the scores and decides whether another round follows.

1. Run `wl review run <slug>` with the longest time limit you have. It can take several minutes. If it
   is cut short, run it again: it goes on with what is missing.
2. When findings are open, read the code of each one. Correct it, or, when the code is right, run
   `wl build answer <slug> <number> "<why the code is right>"`. A second reviewer judges the answer, so
   give the place that proves it. Never weaken a test or hide the line to close a finding. The ones without
   a number hold nothing back: correct those that are right in the same change, while each stays small.
   When the approved spec is what stops a right correction, do not defend the code. Run
   `wl build answer <slug> <number> --spec "<what it has to decide, and why>"`, show the person the
   finding and that reason, and wait. Never use it for something that the spec lets you correct.
3. After a change, run `wl check --for <slug>`. Then run the review again, also when you only answered.
4. When it says that the person decides, show them the open findings and the choices it printed, and
   wait. Never choose for them.

In a headless turn, `wl` runs the review itself: end the turn after the checks.

## Performance

- No work inside a loop that can happen once before it.
- No process, query, request or file read per item where one call would do.
- Think about the size of the data the code will really see, not only the test fixture.
- Prefer the straightforward algorithm unless the data makes it too slow; say so when it does.

## Errors

- Fail with a message that says what went wrong and what to do, at the boundary where the
  input arrives.
- No silent fallbacks that hide a problem, and no catch that swallows an error without reason.
- Keep secrets and personal data out of messages and logs.

## Comments

Explain constraints and rejected alternatives: why the code is this way, what would break if
someone simplified it. Never restate what the code already says. Match the comment density of
the files around you.

## What you tell the person

When the checks pass, describe in a few lines:

- what changed and why it is shaped that way;
- how each criterion was verified, and which ones still need their eyes;
- anything you noticed but left alone because the spec did not ask for it.

The `--why` paragraph at commit says why the change was made and what you rejected, not what the
diff already shows. Pass it as plain paragraphs without line breaks: `wl` wraps the commit itself.

## The summary for the reviewer

The pull request begins with `summary.md`, next to the spec. Keep its headings, and write it for
somebody who has not read the spec:

- Begin with what was wrong or missing, and for whom, in one to three short sentences.
- **What changes**: one bullet for each change that somebody notices.
- **How to try it**: numbered steps by hand, from starting the project to what they should see. Use
  only commands that the repository has. When nobody can try it by hand, say so and name the command
  that proves it.
- **Alternatives rejected**: one bullet for each, with why it lost. Remove it without any.

Put names of code in backticks and the important words in bold. `wl` adds the files, the criteria,
the checks and the review from its records, so do not repeat them.
