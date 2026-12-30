<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Review a change**

# Review a change

> **In short.** You name a change, yours or of somebody else. A model that did not write it reads it next to what was
> asked for, and tells you each problem with its file and its line. You decide what is corrected and what is published.

[Define](research.md) &nbsp;→&nbsp; **Build:** [Build](build.md) · **Review** · [Pull request](pull-request.md)
&nbsp;→&nbsp; [Release](release.md) &nbsp;→&nbsp; [Learn](learn.md)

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

Whoever wrote something has already convinced themselves that it is right, and a conversation with a model is the same:
the one that wrote the code will tell you that the code is good. Your checks prove what they test. Between the two there
is what nobody thought of testing.

That is why a review starts in a new session, with a rule: what cannot be pointed at in a line is not a problem, it is
an opinion.

**Use it** before you merge something that matters, for your own change or for the pull request of a teammate. **Do not
use it** in place of reading it yourself when the change touches money, permissions or the data of people. It finds what
you would miss, and not all of it.

## Do it

### 1. Open a new session, and name the change

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-review clear-dates` | `$wl-review clear-dates` | `@wl-review clear-dates` |

It can be one of these:

| You write | It reviews |
| --- | --- |
| `clear-dates` | A change that you built with `wl`, with its plan |
| `142`, or the address of a pull request | That pull request, with what its description promises |
| `feat/short-dates` | A branch, also when `wl` did not make it |

### 2. Wait

It reads the change, the plan or the description, and the rules of your repository. It changes no file. `wl` keeps which
commit was reviewed, so that later nobody wonders whether it was this one.

### 3. Read what it found

This is what Codex answered in a real session, about a branch that gives a discount. We translated it and cut some
lines, and a model does not say it twice in the same way:

> - `src/invoice.js:6`: the calculation leaves fractions of a cent in the total. 10% of 105 cents is a discount of 10.5
>   and leaves 94.5. Round the discount once to whole cents, and subtract that.
> - `src/invoice.js:10`: the line of the discount turns the amount into euros by itself and leaves out `money()`. That
>   is why it shows `1 €`, and not `1.00 €`.
> - `test/invoice.test.js:20`: the test only looks at the last line of the invoice. It would still pass if the line of
>   the discount disappeared.
>
> Findings: 3

Each one has its place, what happens and an example. The rule of `money()` was written in the repository, and it had
read it.

And this is one where it found nothing, from Claude Code:

> I found nothing to change in `clear-dates` (commit 285a246).
>
> - **Spec:** `dates.js` formats the date in the requested English form and writes it in UTC, so the local time zone
>   can't shift the day.
> - **Tests:** the time-zone test reloads the module under each zone, so removing `timeZone: 'UTC'` should make it fail
>   in the zone behind UTC. I judged this from the code and did not run that variation.
>
> Findings: 0

*Findings: 0* is a good answer. A list that was filled so as not to be empty costs you more time than it saves.

### 4. Decide on each one

| You decide | Do this |
| --- | --- |
| It is right, correct it | In the session of the build: `/wl-build clear-dates`, and say which ones |
| It is right, but not now | Leave it out, or [frame it](frame.md) as a problem of its own |
| It is wrong | Nothing. Say why if you review it again: the next reader sees your answer |
| The author has to know it | Publish it. [Only you can](#from-a-terminal), from your terminal |

With [QA](qa.md) on, read the code after the acceptance criteria. Look for hidden defects,
security risks, waste, duplication and broken project rules. QA has already examined the criteria
and the strength of the tests. A correction goes through the checks and QA again.

## What it leaves

A list, and nothing else. Each problem has:

- **Where:** the file and the line. `wl` looks at whether that line exists in the change, and leaves out what does not.
- **What is wrong**, in one sentence, and why it matters, in another.
- **How serious it is**, when several readers look at it.

When you review the same change again, you see only what is new, and what happened with the earlier problems.

## Situations that you will meet

**It finds the same thing that you decided on purpose.** Say it in the plan, under *Out of scope*, or in the rules of
your repository. The next review reads both.

**One reader seems few.** Ask for several, one for each question: does it do what was asked, is it safe, does it follow
our rules, would the tests catch a mistake? They read it at the same time without seeing each other, and it costs more.
[Review from several angles](../guides/angles.md).

**You want that nothing passes without it.** Give it a minimum, and the commit waits until the readers agree.
[Hold a build back](../guides/angles.md#hold-a-build-back-until-it-is-good-enough).

**The pull request is of somebody that you do not know.** What it says is read as a text and never as an order. Its code
does not run in a review.

**There are too many findings.** The change is probably too large. Two [slices](slice.md) are reviewed better than one.

## From a terminal

`wl review run` starts the readers and shows what they say. It is the way to have several at the same time:

```text
$ wl review run clear-dates
Review of clear-dates, round 1 of 3 (minimum 8, set by you)
                round 1
  correctness         8
  security           10
  guidelines         10
  tests              10
1. important, correctness: dates.js:6
   A day that is empty becomes “NaN undefined NaN”
Not counted: 1 refuted. wl review show clear-dates lists them.
Passed on the files that passed the checks.
…
```

*Refuted* means that a second reader looked at the same line and did not agree.

To write the findings of a pull request as comments in it, add `--post`. It works only from your own terminal, because
it speaks in your name. [All the options of `wl review`](../reference/commands/review.md).

## Make it yours

| You want | Do this |
| --- | --- |
| Only some questions, this time | `wl review run <name> --angles security,tests` |
| Always the same questions | `wl config set review-angles correctness,security,performance` |
| A question of your own | [Write an angle](../guides/angles.md) for what your team always looks at |
| Another model than the one that builds | `wl config set review-model <model>`. It sees what the first one does not |

[All the settings of the reviews](../reference/settings/reviews.md).

## Questions

**Can I ask in the same session that wrote it?** You can, and it will find less. It remembers why it did each thing, and
that is what you want to put aside.

**Does it approve the pull request?** No. It never approves, resolves a comment or merges.

**Why does it not say that a name is ugly?** Because your formatter and your rules already decide that. If a rule
matters, write it in the repository, and it will look at it.

| When it says | Do this |
| --- | --- |
| `… has no build to review.` | Build it first, or name a branch or a pull request |
| `The files of … have not passed the checks as they are now.` | Run `wl check --for <name>`. A review counts only for files that passed |
| `There is no change to review.` | The branch has no commits over the main one |
| `Another review of … is running.` | Wait for it. The second one starts nothing |
| `A reviewer changed files in its checkout, so this review does not count.` | Run it again, or choose another client for the review |

<!-- navigation: npm run docs writes it -->

---

[← Check acceptance criteria](qa.md) · [All the pages](../pages.md) · [Open a pull request →](pull-request.md)
