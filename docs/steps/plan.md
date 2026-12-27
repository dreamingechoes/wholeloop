<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Plan a change**

# Plan a change

> **In short.** You bring an idea, in one sentence. The model reads your code, asks what is missing and writes a plan of
> less than a page, where each promise says how it will be proven. Nothing is built until you say yes.

**Define:** [Research](research.md) · [Frame](frame.md) · **Plan** · [Slice](slice.md) &nbsp;→&nbsp; [Build](build.md) &nbsp;→&nbsp; [Release](release.md) &nbsp;→&nbsp; [Learn](learn.md)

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

A misunderstanding costs one sentence in a plan and one day in a pull request. When you ask a model for code directly,
it fills what you did not say with something reasonable, and you find out what it chose when everything is written.

The plan turns that around. What the model would have guessed is in front of you, as a question or as a decision that
you can read, while changing it is still free.

**Use it** for any change that you want to have built, also a small one. **Do not use it** when you already wrote the
code: [open its pull request](pull-request.md#a-branch-that-you-wrote). If you are not sure that the problem is real,
[frame it](frame.md) first.

## Do it

### 1. Say what you want

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-plan <your idea>` | `$wl-plan <your idea>` | `@wl-plan <your idea>` |

One sentence is enough. Write it as you would say it to a colleague:

```text
/wl-plan Show the dates of an invoice as 7 December 2026
```

You can also start from something that exists: `/wl-plan issue 31`, or the page of a [research](research.md):
`/wl-plan --from date-formats <your idea>`.

### 2. Answer what it asks

It reads the code that shows dates, its tests and the rules of your repository. Then it asks only what it could not find
there. For this idea, it can be something like:

| It asks | Why it matters |
| --- | --- |
| Is it only the invoice, or also the emails? | It is the difference between one file and five |
| In which language is the name of the month? | Your code has one language today, and that can be on purpose |

*I do not know* is a good answer. It stays in the plan as an open question, and not as an invention.

### 3. Read the plan

This is what Claude Code answered in a real session. We cut some lines, and a model does not say it twice in the same
way:

> The spec is ready for your approval:
>
> - **Assumption:** the input is always a valid `YYYY-MM-DD` string.
> - **Decisions I made for you:** month names are in English and the day has no leading zero. Handling missing or
>   malformed dates is out of scope.
> - **Criterion to look at:** the date must not shift by a day in time zones behind or ahead of UTC.
> - **Open questions:** none.
>
> Do you approve the spec, or do you want changes?

Read it in this order. **The decisions made for you** are where a surprise would come from. Then **the criteria**: if
all of them were true, would you be happy? Last, **what stays out**.

### 4. Say yes, or what to change

| You answer | What happens |
| --- | --- |
| *Yes, I approve it* | `wl` records your approval of exactly that text. It ends with the next command: `/wl-build clear-dates` |
| *Use the short name of the month* | It changes the plan and shows it to you again |
| *Leave it for now* | The plan stays there. `wl next` reminds you of it |

Only your own words approve a plan. The model runs the command, and `wl` looks in the conversation for your answer. If
the text changes afterwards, it asks you again.

## What it leaves

It is a file, `spec.md`, that you can also edit yourself:

```markdown
# Show the dates of an invoice in words

## Goal
Everybody reads the date of an invoice the same way.

## Acceptance criteria
- [ ] The month has its name — checked by test "the month has its name"
- [ ] The day is the same in any time zone — checked by test "same day everywhere"
- [ ] An invoice is easy to read — checked by the person

## Success
- [ ] Few questions about dates — checked by metric "questions-about-dates" at most 2

## Out of scope
Dates that are missing or wrong.
```

- **Goal** says what changes and for whom. Not how.
- **Acceptance criteria** are what has to be true for the change to be accepted. Up to seven: with more, it is more than
  one change.
- **Success** is what has to be true *after* people use it. It is what [Learn](learn.md) will look at in a week.
- **Out of scope** is a promise too. It is what keeps a change small.

Each criterion ends with its proof. There are four kinds:

| Proof | Good for | Example |
| --- | --- | --- |
| A test | How something behaves | `checked by test "same day everywhere"` |
| A command | A file, a rule, a size | `checked by command "git check-ignore data/x.json"` |
| The running app | What a page or an API answers | ``checked by app command `curl -fsS "$WHOLELOOP_APP_URL/archive"` `` |
| A person | What only eyes can judge | `checked by the person at 375px width` |

A plan where a person has to check everything is refused: then nothing would be proven before it reaches you.

## Situations that you will meet

**It is larger than it looked.** You asked for *invoices that everybody understands*, and that is three changes. The
model says it and proposes an [initiative](slice.md): one result, and several small changes that go one after another.

**It asks nothing.** The code answered everything, or it decided for you. Look at *Decisions I made for you* before you
say yes.

**You changed your mind after approving.** Say it, or edit `spec.md`. The approval was of the other text, so it asks you
again. If it was already being built, it goes on from what is there.

**You closed the client halfway.** Open it again and ask it to go on with the plan of `clear-dates`. The file is where
it was, and `wl next` says what is missing.

## From a terminal

The skill does all of this for you. You need it when you write the plan by hand, or in a script:

```text
$ wl plan start clear-dates "Show dates as day, month and year"
Spec: ~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates/spec.md
…
Branch: feat/clear-dates
Checks: test (node --test --test-reporter=spec)
…
```

It makes the file. Write it in your editor, and ask `wl` whether it is complete:

```text
$ wl plan check clear-dates
Goal: Everybody reads the date of an invoice the same way.
Criteria:
1. The month has its name — checked by test "the month has its name"
2. An invoice is easy to read — checked by the person
…
```

Then approve what you read:

```text
$ wl plan approve clear-dates
Approved by the person: clear-dates. Next: build it now with /wl-build clear-dates.
```

To have a model write it while you do something else, use `wl run`. It stops when the plan is ready for you:

```sh
wl run --idea "Show the dates of an invoice in words" --type feat
```

[All the options of `wl plan`](../reference/commands/plan.md).

## Make it yours

| You want | Do this |
| --- | --- |
| The sections that your team uses | Name your own file in `spec-template`. [Templates](../guides/rules-and-templates.md#use-your-own-templates) |
| Other readers before you | `wl config set plan-minimum 8`. They [review the plan](../guides/angles.md#review-a-spec), and you see it when it is good enough |
| Another model for the plans | `wl config set plan-model <model>`, for the plans of `wl run` and of the factory. In your client, it is the model of your session. [Models](../reference/settings/models.md) |
| To plan without a conversation | A [policy](../guides/policy.md) with the point `spec`. It approves only a plan that keeps the criteria of its task word for word |

## Questions

**Do I need a plan for a change of one line?** Yes, and it will be three lines long. What you save is finding out later
that the line was another one.

**Where is the file?** Outside your repository, so that it does not appear in your commits. `wl open clear-dates` shows
where.

**Can I plan several at the same time?** Yes. Each one has its name, its file and, later, its own folder. `wl next` says
what waits for you.

| When it says | Do this |
| --- | --- |
| `The spec at … is not written yet.` | The file still has its empty parts. Write it there, or ask the skill to go on |
| `The plan has changed since it was shown for approval.` | Somebody edited it after you read it. Run `wl plan check <name>` and read it again |
| `… is a framed problem: it is decided, not approved.` | Decide it with `wl frame decide`, and then plan it with `--from` |
| `A spec named … already exists at …` | Choose another name, or go on with the one that is there |
| `… is not merged yet, and … comes after it.` | That part of a [large idea](slice.md) waits for another one |

<!-- navigation: npm run docs writes it -->

---

[← Frame a problem](frame.md) · [All the pages](../pages.md) · [Split a large idea →](slice.md)
