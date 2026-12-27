<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Split a large idea**

# Split a large idea

> **In short.** You have an idea that needs several changes. The model divides it into small ones, each useful and
> reviewed by itself, and you approve the whole before the first one is built. At the end you look at one result.

**Define:** [Research](research.md) · [Frame](frame.md) · [Plan](plan.md) · **Slice** &nbsp;→&nbsp; [Build](build.md) &nbsp;→&nbsp; [Release](release.md) &nbsp;→&nbsp; [Learn](learn.md)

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

A large change is reviewed badly: with forty files in front, people look at the names and say yes. It also waits for its
slowest part, and when something goes wrong nobody knows which of the ten ideas inside it was the reason.

Small changes solve that, and bring a problem of their own: after the third one, somebody has to remember what they were
for. That is what is written here. We call the whole an *initiative*, and each part a *slice*.

**Use it** when the idea needs more than one pull request, or when some part of it is useful before the rest. **Do not
use it** to divide the work by layers, such as first the database and then the screen. None of those is useful by
itself. If you doubt, [plan it](plan.md): the model tells you when it does not fit in one.

## Do it

### 1. Say what the whole is for

It is the skill of the plans. Say that it takes several changes:

| Claude Code | Codex | OpenCode |
| --- | --- | --- |
| `/wl-plan <idea>, in several changes` | `$wl-plan <idea>, in several changes` | `@wl-plan <idea>, in several changes` |

```text
$wl-plan Everybody understands an invoice without asking us, in several changes
```

You can also start from a [problem](frame.md), or from a document that you already have: *start from docs/invoices.md*.

### 2. Answer what it asks

| It can ask | Why it matters |
| --- | --- |
| What is the smallest part that already helps somebody? | It is the first slice |
| How will you know that the whole worked? | All the slices share one result |
| Does something have to wait? | Those that wait for nobody can be built at the same time |

This is what Codex asked in a real session. We translated it and cut some lines, and a model does not say it twice in
the same way:

> The email and the printed invoice use the same text. They already show the number, the date, the amounts and the
> totals. The unit price is missing, and a label that explains what the date means.
>
> 1. Who usually asks for explanations, and what do they ask? A real example would help to decide which change goes
>    first.
> 2. What should that person be able to explain after they read the invoice? I propose that they identify it, understand
>    each charge and can check the total.
> 3. How do you want to check the result? Do you prefer to measure how many questions you receive for every 100
>    invoices?

It had read the code before it asked. The last question is the one that people skip most, and the one that this step is
for.

### 3. Read the division

With your answers, it writes the parts. These are the ones of an invented project:

```markdown
## Slices
- [ ] month-names (feat): The month of a date has its name.
  Covers: acceptance 1; instruments questions-about-invoices; adds flag readable-invoices
- [ ] total-first (feat): The total is the first line of an invoice.
  Covers: acceptance 1
- [ ] plain-words (docs, after none): The help explains each word of an invoice.
```

Read it in this order. **The first slice**: would you be happy if only that one arrived? Then **the order**: is each one
waiting for a good reason? Last, **the result**: it is what you will look at when everything is out.

### 4. Approve it

A person always approves the whole, also when a [policy](../guides/policy.md) approves plans. Then the plan of the first
slice begins, and from there each one is a [change](plan.md) like any other: its plan, its build, its pull request.

### 5. Go on with the next one

You do not have to remember the order. `wl next` says which slice can start, and `/wl-learn` or `/wl-build` tell you
when they finish the one before. In a terminal, you see all of them:

```text
$ wl status readable-invoices
readable-invoices  approved  initiative, 0 of 3 slices merged; next month-names, plain-words (for
                             7m)
```

## What it leaves

A file, `initiative.md`, which some teams call a PRD: the problem, the goal, how the result is measured, and between two
and seven slices. This is a slice:

```markdown
- [ ] signup-form (feat, in email-signup): Add the form to every post.
  Covers: acceptance 1; instruments signup-rate; adds flag email-signup
```

- **A name**, which is also the name of its plan and of its branch.
- **What is there when it is merged**, in one sentence.
- **What it covers** of the acceptance of the whole, and the number or the flag that it brings.

A slice waits until the one before it is merged. One that waits for nobody says `after none`.

```mermaid
flowchart LR
  prd{{You approve the whole}} --> one(First slice):::make
  one --> two(Second slice):::make
  prd --> free(A slice that waits for nobody):::make
  two --> out[Released]:::ship
  free --> out
  out --> learn{{You decide on the result}}
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef make fill:#ede9fe,stroke:#6d28d9,color:#2a1065
  classDef ship fill:#dcfce7,stroke:#15803d,color:#052e16
```

[The formats of the documents](../reference/documents.md#a-prd) has each part.

## Situations that you will meet

**The plan changes halfway.** It always does. Edit the file, or ask for the change, and approve it again. You can add
slices, and move or remove the ones that have not started. What is merged stays.

**Two people work on it.** Each one takes a slice that waits for nobody, in their own computer or session.

**You want it to go on alone.** Give the slices to the [factory](../guides/queue.md), once they are issues.

### Publish it for your team

`wl` can make a milestone and an issue for each slice, on your code host or in
[your tracker](../extending/tracker.md#publish-slices-to-another-tracker). First it only shows them:

```text
$ wl plan publish readable-invoices
The project is public: anyone can read what this publishes.
To publish at https://github.com/example/dates

=== Milestone (create): Everybody understands an invoice
…
=== Issue of month-names (create): The month of a date has its name
…
```

With `--create`, they are made. If the connection fails, the same command goes on with what is missing. What your team
writes around the text of `wl` stays. It adds no label, so the factory takes an issue only after somebody labels it.

### Release it in parts

The whole is released and measured once, when every slice is merged. When a part is useful before the rest, list it
under `## Scopes` with the numbers that belong to it, and name it in its slices:

```markdown
## Scopes
- [ ] email-signup: Readers can subscribe from any post.
  Measured by: signup-rate, form-errors
- [ ] weekly-digest (after email-signup): Subscribers receive one email a week.
  Measured by: open-rate

## Slices
- [ ] signup-form (feat, in email-signup): Add the form to every post.
  Covers: acceptance 1; instruments signup-rate; adds flag email-signup
- [ ] confirm-address (feat, in email-signup): Confirm the address before the first email.
  Covers: acceptance 2
- [ ] send-digest (feat, in weekly-digest): Send the posts of the week.
  Covers: acceptance 3; instruments open-rate; adds flag weekly-digest
```

Under `## Rollout`, a heading with the name of each scope has its flag and its steps. Then use that name, as in
`wl rollout email-signup` or `wl learn email-signup`. A scope can be dropped without the others. There are two to four,
and most ideas need none.

## From a terminal

```text
$ wl plan start readable-invoices --type initiative "Everybody understands an invoice"
Initiative: ~/.wholeloop/projects/dates-5b0e7c91d2/work/readable-invoices/initiative.md
Approvals: spec-and-result
Budget: 25.0k output tokens; check with wl plan check readable-invoices
…
```

Write the file, look at it with `wl plan check readable-invoices`, and approve it. The answer has the command of the
first slice:

```text
$ wl plan approve readable-invoices
Approved by the person: readable-invoices, with 3 slices. Next: plan its first slice now:
wl plan start month-names --type feat --in readable-invoices "The month of a date has its name."
```

[All the options of `wl plan`](../reference/commands/plan.md).

## Make it yours

| You want | Do this |
| --- | --- |
| To start from a document that you have | `--prd <path>` |
| The parts that your team uses in a PRD | Name your own file in `prd-template`. [Templates](../guides/rules-and-templates.md#use-your-own-templates) |
| Other readers before you | `wl config set plan-minimum 8`. It is only advice here: [the approval is yours](../guides/angles.md#review-a-spec) |
| The issues in another tracker | [Connect it](../extending/tracker.md) |

## Questions

**How large is a slice?** What somebody can review with attention in one sitting. If its plan needs more than seven
criteria, it is two.

**Can I build two at the same time?** Yes, when neither waits for the other. Each one has its own folder.

**Is an initiative the same as a goal?** No. Here you know the changes before you start. With a
[goal](../guides/goals.md) you know a number, and each attempt depends on what the last one did.

| When it says | Do this |
| --- | --- |
| `… is not merged yet, and … comes after it.` | Finish that slice, or say `after none` if this one does not need it |
| `The PRD of … has changes that are not approved.` | Approve it again before you publish it |
| `… is not a slice of …. Its slices are …` | Use one of those names, or add the slice and approve the whole again |
| `The rollout starts after every slice of … merges.` | Merge or drop what is left. `wl status <name>` lists it |

<!-- navigation: npm run docs writes it -->

---

[← Plan a change](plan.md) · [All the pages](../pages.md) · [Build a change →](build.md)
