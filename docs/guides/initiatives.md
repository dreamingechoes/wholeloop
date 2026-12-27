<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Split an initiative**

# Split an initiative

You will have a large idea divided into small changes, each one built, reviewed and merged by itself, with one result to
look at in the end.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Write the plan of all of it](#write-the-plan-of-all-of-it)
- [Build it slice by slice](#build-it-slice-by-slice)
- [Publish it for your team](#publish-it-for-your-team)
- [Release it in parts](#release-it-in-parts)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

- The idea needs more than one change, or some part of it is useful before the rest. If not, [plan it](../steps/plan.md).
- A [problem](../steps/frame.md) helps, and is not needed.

## Write the plan of all of it

In a client, ask for it: `/wl-plan` in Claude Code, `$wl-plan` in Codex or `@wl-plan` in OpenCode, and say that it takes
several changes. In a terminal:

```text
$ wl plan start readable-invoices --type initiative "Everybody understands an invoice"
Initiative: ~/.wholeloop/projects/dates-5b0e7c91d2/work/readable-invoices/initiative.md
Approvals: spec-and-result
Budget: 25.0k output tokens; check with wl plan check readable-invoices
…
```

That file is a PRD: the problem, the goal, how the result is measured and two to seven slices. [The formats of the
documents](../reference/documents.md#a-prd) explains each section. `--prd <path>` starts from one that you have.

`wl plan check` says what is missing, and `wl plan approve` shows the first slice:

```text
$ wl plan approve readable-invoices
Approved by the person: readable-invoices, with 3 slices. Next: plan its first slice now:
wl plan start month-names --type feat --in readable-invoices "The month of a date has its name."
```

A PRD is always approved by a person.

## Build it slice by slice

```mermaid
flowchart LR
  prd{{You approve the PRD}} --> one(First slice):::make
  one --> two(Second slice):::make
  prd --> free(A slice that waits for nobody):::make
  two --> out[Released]:::ship
  free --> out
  out --> learn{{You decide on the result}}
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef make fill:#ede9fe,stroke:#6d28d9,color:#2a1065
  classDef ship fill:#dcfce7,stroke:#15803d,color:#052e16
```

Each slice is a [change](../steps/plan.md) like any other, started with `--in <initiative>`. It waits until the one before
it is merged. One that needs nobody says `after none`, and can be built at the same time in another session.

`wl next` says which slice can start, and `wl status readable-invoices` shows where each one is:

```text
$ wl status readable-invoices
readable-invoices  approved  initiative, 0 of 3 slices merged; next month-names, plain-words (for
                             7m)
```

To change the plan, edit it and approve it again. You can add slices, and move or remove the ones that have not started.

## Publish it for your team

```text
$ wl plan publish readable-invoices
The project is public: anyone can read what this publishes.
To publish at https://github.com/example/dates

=== Milestone (create): Everybody understands an invoice
…
=== Issue of month-names (create): The month of a date has its name

## Problem
People write to support because they do not understand their invoice.

## What this delivers
The month of a date has its name.

## Acceptance criteria
- [ ] The dates and the total of an invoice need no explanation.
…
```

This only shows it. With `--create`, `wl` makes a milestone and one issue for each slice on your code host, or in
[your tracker](../extending/tracker.md#publish-slices-to-another-tracker). If the connection fails, the same command goes on
with what is missing. What your team writes around the text of `wl` stays.

`wl` adds no label, so the [factory](queue.md) takes an issue only after somebody labels it.

## Release it in parts

One initiative is released and measured once, when every slice is merged. When a part is useful before the rest, list it
under `## Scopes` with the metrics that belong to it, and name it in its slices:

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
`wl rollout email-signup` or `wl learn email-signup`. A scope can be dropped without the others. There are two to four, and
most initiatives need none.

## What can go wrong

| Message | What to do |
| --- | --- |
| `… is not merged yet, and … comes after it.` | Finish that slice, or say `after none` if it does not need it |
| `The PRD of … has changes that are not approved.` | Approve it again before you publish it |
| `… is not a slice of …. Its slices are …` | Use one of those names, or add the slice and approve the PRD |
| `The rollout starts after every slice of … merges.` | Merge or drop what is left. `wl status <initiative>` lists it |

## Next

- [Release a change](../steps/release.md), with the name of the initiative
- [Take tasks from a tracker](queue.md), to have the slices built alone

<!-- navigation: npm run docs writes it -->

---

[← Follow the work](follow-the-work.md) · [All the pages](../pages.md) · [Work towards a goal →](goals.md)
