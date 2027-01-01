<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Stories](../pages.md#stories) › **A large idea**

# A large idea

> **In short.** People write to support because they do not understand their invoice. This story goes from that
> complaint to three small changes and one number that says whether it helped.

Ada works in the team of invoices. The project is the one of all these pages, a small module that writes dates and
invoices. She uses Codex, so the skills begin with `$`. In Claude Code they begin with `/`, and in OpenCode with `@`.

<!-- contents: npm run docs writes them -->
## Table of contents

- [1. A complaint, and not a solution](#1-a-complaint-and-not-a-solution)
- [2. One result, in several changes](#2-one-result-in-several-changes)
- [3. The first part](#3-the-first-part)
- [4. The other two](#4-the-other-two)
- [5. People get it](#5-people-get-it)
- [6. Did it help?](#6-did-it-help)
- [What to take from it](#what-to-take-from-it)
<!-- end of the contents -->

## 1. A complaint, and not a solution

Somebody says in a meeting: *we need a new design for the invoice*. It could be true. Before six weeks of work, Ada asks
what the problem is:

```text
$wl-frame People write to us because they do not understand their invoice
```

The model looks in the project, asks who feels it and how often, and writes one page. This is the part that matters:

```markdown
## Problem
People write to us to ask what they have to pay and until when.

## Evidence
- Support answered it nine times in November. Source: the inbox of support.

## Unknowns
- Whether the ones who do not write understand it.

## Success measure
At most three questions in a month.
```

There is a number, *nine times in November*, with the place where it was read. And there is something that nobody knows,
which stays written.

> **Ada decides:** go ahead, because nine questions in a month are too many.

```text
$ wl frame decide confusing-invoices go --note "Nine questions in a month"
Go ahead with confusing-invoices: Nine questions in a month
Next: plan it now with /wl-plan --from confusing-invoices <idea>, in this turn, up to its approval.
```

If it had been one question in a year, she would have said *drop*, and this story would end here. That is a good end
too.

## 2. One result, in several changes

A new design is large, and most of it would not touch the problem. So she asks for the smallest changes that do:

```text
$wl-plan Everybody understands an invoice, in several changes
```

The model writes a document with the goal, how the result is measured and the parts. Ada reads the parts first:

```markdown
## Slices
- [ ] month-names (feat): The month of a date has its name.
  Covers: acceptance 1; instruments questions-about-invoices; adds flag readable-invoices
- [ ] total-first (feat): The total is the first line of an invoice.
  Covers: acceptance 1
- [ ] plain-words (docs, after none): The help explains each word of an invoice.
```

Each one is useful by itself. `plain-words` says `after none`: it does not wait for the others, so somebody else could
begin with it today.

> **Ada decides:** yes. She approves the whole once.

```text
$ wl plan approve readable-invoices
Approved by the person: readable-invoices, with 3 slices. Next: plan its first slice now:
wl plan start month-names --type feat --in readable-invoices "The month of a date has its name."
```

## 3. The first part

From here, each part is a [change like any other](first-change.md): its plan, its build, its review and its pull
request. The command of the first one is already in the answer. Codex goes on with it by itself.

The same day it is merged. `wl` writes its notes, and says what comes next:

```text
$ wl release month-names
# feat(dates): name the month

Slice 1 of 3 of readable-invoices: The month of a date has its name.

Everybody reads the date of an invoice the same way.

Merged as 9f2c41b on 2026-12-07: https://github.com/example/dates/pull/1
…
## Before release

- [ ] Prepare the board of the launch with `wl learn readable-invoices --board`.
- [ ] Set flag.readable-invoices to 100%.
…
Next: wl next, and follow it now.
```

## 4. The other two

Ada does not have to remember where she was. She closes everything, and the next morning, in another client:

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-plan What is next?` | `$wl-plan What is next?` | `@wl-plan What is next?` |

It reads the record and goes on with `total-first`. A teammate takes `plain-words`. When the last one is merged, all the
parts are there:

```text
$ wl release plain-words
# docs(help): explain the words of an invoice

Slice 3 of 3 of readable-invoices: The help explains each word of an invoice.

Whoever does not know a word finds it in the help.

Merged as 9f2c41b on 2026-12-07: https://github.com/example/dates/pull/1
…
## Before release

- [ ] Prepare the board of the launch with `wl learn readable-invoices --board`.
…
```

## 5. People get it

The three changes are behind one flag, `readable-invoices`, so nobody has seen half an invoice. Now it is opened once.
The team looks at it first, and then everybody:

```text
$ wl rollout readable-invoices --decision widen --note "The team has seen it"
Rollout: flag.readable-invoices at 0%, read back 100% after applying the prepared change (observed).
- entry: always · met (declared by the person)
Decision: widen · The team has seen it
Prepared change: In the flag dashboard, set readable-invoices to 100%.
Next: run wl rollout readable-invoices --applied after the person applies the change.
```

She changes the flag in the tool of her team, and `wl` reads it again before it counts:

```text
$ wl rollout readable-invoices --applied
Rollout: flag.readable-invoices at 100% (step 1), complete (observed).
Decision: widen · The team has seen it
```

## 6. Did it help?

The plan promised *at most three questions in a month*. A month later, `$wl-learn readable-invoices` asks for the
number, because it is in the inbox of support and no program reads it:

```text
$ wl learn readable-invoices --metric questions-about-invoices --value 2
questions-about-invoices: 9 before (9 (measured 2026-12-01 · the inbox of support)), 2 now (declared
by the person · person), -77.78%: target at most 3, met
```

> **Ada decides:** keep it. From nine to two.

```text
$ wl learn readable-invoices --decision keep --note "From nine to two"
questions-about-invoices: 9 before (9 (measured 2026-12-01 · the inbox of support)), 2 now (declared
by the person · person), -77.78%: target at most 3, met
The spec says nothing about how to tell whether the change succeeded.
Recorded: keep. Reason: From nine to two
Flag removal proposal: ~/.wholeloop/projects/dates-5b0e7c91d2/work/readable-invoices/remove-flag.md
(prepared).
```

Nobody made the new design. It may still be a good idea, but not for this problem.

## What to take from it

- **The problem was cheaper to look at than the solution.** One page, against six weeks.
- **Three small changes were easier to review than one large.** And the second did not wait for a meeting.
- **The number was written before the work.** Nobody could choose, a month later, the one that looked best.

**To go on:** [Frame a problem](../steps/frame.md) · [Split a large idea](../steps/slice.md) ·
[Release a change](../steps/release.md) · [Learn from a change](../steps/learn.md)

<!-- navigation: npm run docs writes it -->

---

[← A change through the full flow](full-flow.md) · [All the pages](../pages.md) · [A first night of the factory →](first-night.md)
