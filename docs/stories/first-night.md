<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Stories](../pages.md#stories) › **A first night of the factory**

# A first night of the factory

> **In short.** At ten in the evening there are tasks that nobody starts. In the morning, one of them is a draft pull
> request with its evidence, and the others wait for a reason that you can read. This story goes hour by hour.

Do it when you have made some changes with `wl` and its drafts are good. The project is the one of all these pages.
Everything that `wl` prints here comes from running it with a small program in the place of the model, so your words and
your numbers will be others.

<!-- contents: npm run docs writes them -->
## Table of contents

- [In the afternoon: the tasks](#in-the-afternoon-the-tasks)
- [Before the first night: the walls](#before-the-first-night-the-walls)
- [At nine: the permission](#at-nine-the-permission)
- [At ten: it starts](#at-ten-it-starts)
- [At ten past ten: it asks](#at-ten-past-ten-it-asks)
- [During the night](#during-the-night)
- [At eight: the coffee](#at-eight-the-coffee)
- [Leave it, or stop it](#leave-it-or-stop-it)
- [When the first night goes wrong](#when-the-first-night-goes-wrong)
<!-- end of the contents -->

## In the afternoon: the tasks

Ada looks at the tracker and puts the label `wl-autonomous` on the tasks that she would give to a new colleague without
explaining more. One of them is this:

```markdown
Invoices show the month as a number

Type: fix

People read 2026-12-07 as the 12th of July.

## Acceptance criteria
- [ ] The month has its name — checked by test "the month has its name"
```

What makes it a good one is its last line. **It says how to know that it is done.** Then she tells `wl` where the tasks
are, and asks what it would take:

```sh
wl config apply github-issues
```

```text
$ wl factory next
1. 31  Invoices show the month as a number: place 1 in the queue
Not now:
  32  Show the time of a payment: of kind feature, which is not a kind of work, and the policy
      covers fix
```

It does not take the second one, and says why. Nothing has started: this only looks.

## Before the first night: the walls

Nobody will be there to see what a model does. So last week she [gave the turns and the checks an
environment](../guides/isolation.md), where they have the project and nothing else of her computer. `wl` tries it before
each grant, and refuses when something gets through.

## At nine: the permission

Nobody will be there to approve, so she writes beforehand what may be decided without her. The first night, only up to a
draft. First she sees how that policy behaves, in an invented project:

```text
$ wl policy rehearse --until draft --points spec,result --review angles
An invented project, with your settings. Nothing of yours is changed.
  A task from the queue to the end of the grant          one draft
  The plan leaves out something that the task asks for   stopped, nothing published
  The grant is revoked during a turn                     stopped, nothing published
  Somebody that you do not trust writes the task         not started, and you would be told
  The answer to the draft is lost                        one draft
…
5 of 5 as it should. 6 s, no model used.
Give it with: wl policy grant --until draft --points spec,result --review angles
```

Then she gives it. It needs a minimum for the reviews, because nobody else will read the change before the draft:

```sh
wl config set review-minimum 8 --user
```

```text
$ wl policy grant --until draft --points spec,result --review angles
It ends at draft, on 2026-12-14. Points: spec, result.
Kinds: fix. Paths: all. Forbidden: none declared.
For each change: 3 attempts, 300 changed lines, 24000 output tokens and 3600s.
For each day: 4 runs, 64000 output tokens and 14400s.
Held: the attempts, the lines, the runs and the time of each turn. The tokens are looked at between
answers: one answer can pass them, and nobody knows by how much.
Tasks that it starts: those of ada.
A review by angles counts for result: 4 angles, minimum 8.
Nobody reads a change before its draft. Merging it is yours.
A change that alters how it is checked waits for you. --check-changes lets the policy accept it.
…
```

She reads it and types `yes`. It covers corrections only, with 300 lines at most. It cannot merge, and it ends by itself
in a week.

## At ten: it starts

```sh
wl config apply notify-macos --user
wl factory --watch --stay
```

The first line is for her desktop, and on Linux it is `notify-linux`. The second one works until she stops it. She
leaves the computer on, with that terminal open.

## At ten past ten: it asks

A message arrives. The task does not say something, and the model does not guess it:

```text
$ wl status invoices-show-month-as-number
Waiting for your answer or decision
  invoices-show-month-as-number  planning  Should the month have its whole name? Next:
                                           wl answer invoices-show-month-as-number "<answer>" (for
                                           7m, 40s and 640 output tokens in 1 turn)
Item 31 went before the rest for this: place 1 in the queue.
```

She answers, and goes to bed. The factory goes on with it at its next look:

```text
$ wl answer invoices-show-month-as-number "Yes, with its whole name"
Recorded your answer to: Should the month have its whole name?
…
```

If she had been asleep already, it would have waited until the morning, without stopping the other tasks.
[You can also say beforehand](../guides/answer.md#let-the-model-settle-a-question) what happens with a question.

## During the night

```mermaid
flowchart TB
  take[Take the task] --> plan(Plan it):::think
  plan -- it has a question --> ask{{Ada answers}}
  ask --> plan
  plan --> build(Build it):::make
  build --> check[wl runs the checks]
  check -- failed --> build
  check -- passed --> read(Four readers look at it):::make
  read -- below 8 --> build
  read -- 8 or more --> draft[(A draft, for the morning)]
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef think fill:#dbeafe,stroke:#1d4ed8,color:#0b1f4d
  classDef make fill:#ede9fe,stroke:#6d28d9,color:#2a1065
```

## At eight: the coffee

She stops it, because she needs the computer, and reads what it did:

```sh
wl factory stop
```

```text
$ wl factory report
Factory stopped. Intake stopped at the person’s request.
- 31 Invoices show the month as a number: draft (40s, 10440 output tokens).
  Models: local-model with its default model (plan, build) 4.8k output tokens in 4 turns;
  local-model with its default model (review: correctness, guidelines, security, tests) 5.6k output
  tokens in 4 turns.
  Review rounds: 1. The last one reached the minimum of 8.
    Scores of the last one: correctness 10, security 10, guidelines 10, tests 10
  Why now: place 1 in the queue
  Pull request: https://github.com/example/dates/pull/1 (no checks)
…
  result decided by policy policy-4c21d7. Review by angles 10, 10, 10, 10, minimum 8. No person read
  the change. Passing attempt 1 for tree 9f2c41b07d6e58a3c1b4f0927ae6d85b3c7f1e02.
…
Escalations:
- invoices-show-month-as-number (question): waited 14m, answered. Should the month have its whole
  name?
Not now:
  32  Show the time of a payment: of kind feature, which is not a kind of work, and the policy
      covers fix
Nothing in the queue can start before a merge. Look first at:
  https://github.com/example/dates/pull/1, which frees 32
Total: 40s, 10440 output tokens.
…
```

The second task is still waiting, with its reason. She opens the pull request. It is a draft, and it says that **no
person read it**: a policy approved the plan and the result, and here is what it looked at. She can see the same
decisions here:

```text
$ wl policy report
invoices-show-month-as-number: spec decided by policy policy-4c21d7. Checked spec
7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f for tracker item 31.
invoices-show-month-as-number: result decided by policy policy-4c21d7. Review by angles 10, 10, 10,
10, minimum 8. No person read the change. Passing attempt 1 for tree
9f2c41b07d6e58a3c1b4f0927ae6d85b3c7f1e02.
invoices-show-month-as-number: Seen afterwards: its pull request.
```

`wl view` has it in a page, with the plan, the evidence and the score of each reader.

> **Ada decides.** She reads twelve lines of code, tries it once and merges it. If something was not right, she would
> write it in the line, and the factory would correct it at its next pass.

## Leave it, or stop it

| She wants | Command |
| --- | --- |
| To use the computer for something else today | `wl factory stop`, and `wl factory start` when it can go on |
| To have it free now | `wl factory stop --now`. Each task goes on later from its last step |
| To take the permission away | `wl policy revoke` |
| To have it every night, also after a restart | [Have your system keep it](../guides/factory.md#have-your-system-keep-it) |

## When the first night goes wrong

**There is nothing in the morning.** `wl factory report` has the reason. On a first night, the usual ones are a client
that asked for a sign-in, checks that already failed in the main branch or no task with criteria.

**There is something, and it is not good.** Do not correct the code. Look at what the task said, and at what it did not
say. The second night is better because of the tasks, and rarely because of the model.

**It cost more than you thought.** `wl cost` says where. `--runs`, `--tokens` and `--preset overnight` limit
[the next one](../guides/policy.md#give-it).

**To go on:** [Take tasks from a tracker](../guides/queue.md) · [Keep the factory running](../guides/factory.md) ·
[Give a policy](../guides/policy.md)

<!-- navigation: npm run docs writes it -->

---

[← A large idea](large-idea.md) · [All the pages](../pages.md) · [Research a question →](../steps/research.md)
