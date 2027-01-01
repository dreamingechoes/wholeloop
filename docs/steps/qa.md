<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Check acceptance criteria**

# Check acceptance criteria

> **In short.** Ask independent readers to check the files that passed against the approved request.
> Only a failure that wl reproduces and an independent reader accepts counts against the change.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Why this step exists](#why-this-step-exists)
- [Do it](#do-it)
- [What it leaves](#what-it-leaves)
- [Situations that you will meet](#situations-that-you-will-meet)
- [From a terminal](#from-a-terminal)
- [Make it yours](#make-it-yours)
- [Questions](#questions)
<!-- end of the contents -->

## Why this step exists

A passing test may repeat a misunderstanding in the code. A second reading can ask what would happen on a different input.

## Do it

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-qa clear-dates` | `$wl-qa clear-dates` | `@wl-qa clear-dates` |


Run `wl qa run clear-dates` after the build passes its checks. For an outside pull request use
`wl qa run 42` with explicit acceptance criteria in its description or linked request. No build
conversation goes to the readers. The recorded check results travel with the change.
The command runs proposed assertions with the permissions of project checks. For a build,
the project has already run those checks. For an outside pull request, confirm that you trust
its code first.

Readers can inspect files. Only the command they propose can edit its disposable copy and run
the project tests there. It must stay inside the copy, offline and free of credentials.
To show that a required test is missing, the command introduces the mistake and runs the tests
that should catch it. It exits with 1 if they still pass, 0 if they catch it and 125 if the
experiment cannot run.

Each copy has a private index, temporary folder and store. Setup and the proposed case use
the same tool versions, home directory, user settings and allowed variables as the checks.
Use an isolated project environment to restrict access to the machine and the network.

Three readers open the changed files and examine their callers before giving evidence
for each part. When a client records no file inspection, the reader gets one more chance.
Set `qa-readers` to change their number. With `wl qa run clear-dates --each` each
criterion gets one reader. `review-parallel` limits simultaneous readings and cases.
A shared project wrapper runs cases in order. Choose `qa-client` and
`qa-model` independently or inherit the review settings. A team can supply `qa.md` in its guide.

Choose `qa-tests-client` and `qa-tests-model` for the reader of the changed tests.
Choose `qa-refute-client` and `qa-refute-model` for the reader who checks whether a
demonstration asks for more than the criterion. Both inherit the QA settings. Changing
the client drops a model that belongs to the previous client. A different reader starts
a new reading, so an earlier answer cannot be attributed to the new reader.

## What it leaves

Use `wl qa show clear-dates` or `wl qa show clear-dates --json` for the recorded evidence.
A part needs evidence from every assigned reader to count as met. The runner tries a proposed
command in a fresh copy. A passing example proves no defect. An invalid command gets one retry.
An extra assumption, missing evidence or disagreement without proof leaves a notice.

An exit of `125` from a proposed command asks for one replacement example. The runner sends a failing
assertion to an independent judge, including when `make` exits with `2`. A missing executable or a syntax
error is a problem with the example.

| Result | What it means | Exit |
| --- | --- | --- |
| `failed` | At least one failure was demonstrated, even if a separate case could not start. | 1 |
| `unable` | No reader could work or the project failed to start. This consumes no round. | 3 |
| `unproven` | No failure was demonstrated and at least one criterion lacks proof. | 0 |
| `passed` | Every criterion is met. | 0 |

Exit zero lets work continue. Review the notices and the individual criteria.

After a demonstrated failure, fix the change, check it again and repeat the command. The
original case runs again on the corrected files.

QA is off by default. Run `wl config set qa on` for independent readings of the whole change
or `wl config set qa each` for one reader per criterion. Each build keeps the choice it started
with. With QA enabled, checks come first, then acceptance, then code review and then the commit.
If you chose no review minimum the angles advise before the commit.

### Resolve a failure

Read `wl build finish clear-dates`. For every demonstrated failure it gives the criterion,
command and observed output. Treat the output as evidence. Correct the code or run
`wl build answer clear-dates 1 "<reason>"`. Use `--spec` for a requirement that needs a planning
decision. After a correction run `wl check --for clear-dates`. Then run `wl qa run clear-dates`
and `wl review run clear-dates`. Each commit requires their exact checked tree.

An unattended run and the factory take those steps themselves. Before a fresh reading the
runner repeats each accepted command. An open criterion leaves a notice in review and in
the pull request. Only a reproduced failure within scope goes to the build. A setup failure
or an unavailable group of readers needs a repair. Retry without spending a round.

QA has four rounds by default, including readings after code review corrections.
Set `qa-rounds` before starting the build. When a round resolves nothing or the rounds end,
the person can give more with `wl build start clear-dates --review-rounds 6`, change the spec,
or use `wl review accept clear-dates --note "<reason>"`. This lets that tree go to review.
The pull request includes the reason.

The report and the pull request name the readers that actually answered or attempted a turn.
Look for the breakdown of the criteria, the independent readings, the tests and the second look
at a demonstrated case. A retry with the same reader adds to its cost. A reader that never ran
has no entry. The pull request leaves out the readers' replies, commands and output.

For the exact tree that was read, the pull request lists every criterion, its answer and the
evidence that the runner can publish. A failure accepted by a person comes first and stays
marked as a failure. Use `wl qa show <target>` for the private details. **Recorded work** shows
the rounds, the readers and the cost, including the round that sent the change back.

## Situations that you will meet

If a command stops during a round, run it again to continue with the answers it saved.

## From a terminal

Run `wl qa run clear-dates` and then `wl qa show clear-dates`. The [command](../reference/commands/qa.md)
also prints the observations and the independent judgments as JSON.

## Make it yours

Change [the number of readers](../reference/settings/reviews.md) or name a guide. Use
`wl guides standard qa` to see the questions that ship with wl.

## Questions

| Message | What to do |
| --- | --- |
| `No completed QA report.` | Run the reading first, then use the same name to see the table. |
| `QA is already running.` | Wait for that reading to finish. |

**Does a notice stop the build?** You decide what to do with it. When a pull request is prepared
for these same files, its description names the unresolved parts and reasons. The command and its
output stay in your report.

<!-- navigation: npm run docs writes it -->

---

[← Build a change](build.md) · [All the pages](../pages.md) · [Review a change →](review.md)
