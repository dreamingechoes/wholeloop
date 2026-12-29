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
The command runs proposed shell commands with the permissions of project checks. Only use it
on trusted changes.

A separate checkout protects the index. Use an isolated project environment
to limit access to the machine and the network.

Three readers each look at the whole change, then supply evidence for every part of each
criterion. Set `qa-readers` to change their number. With `wl qa run clear-dates --each` each
criterion gets one reader. Both modes respect `review-parallel`. Choose `qa-client` and
`qa-model` independently or inherit the review settings. A team can supply `qa.md` in its guide.

## What it leaves

Use `wl qa show clear-dates` or `wl qa show clear-dates --json` for the recorded evidence.
A part needs evidence from every assigned reader to count as met. The runner tries a proposed
command in a fresh copy. A passing example proves no defect. An invalid command gets one retry.
An extra assumption, missing evidence or disagreement without proof leaves a notice.
Review the notices even when the reading passes. An unavailable environment costs no round.

After a demonstrated failure, fix the change, check it again and repeat the command. The
original case runs again on the corrected files. The phase runs only on request and does
not gate a commit or replace a review.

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
