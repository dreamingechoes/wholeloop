<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl factory**

# wl factory

> **In short.** Takes the tasks of your tracker, one after another or several at once, and works on each one as far as
> your policy says.

<!-- generated: usage -->

```text
wl factory
wl factory --watch
wl factory --watch --stay
wl factory next
wl factory accept
wl factory report
wl factory stop
wl factory start
wl factory service
wl factory service install
wl factory service remove
wl factory service check
```

**Class:** [provisional](../stability.md)

<!-- end: usage -->

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you use it](#when-you-use-it)
- [In your client](#in-your-client)
- [In a terminal](#in-a-terminal)
- [Options](#options)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## When you use it

| You want | Run |
| --- | --- |
| To see which task is next, and why the others wait | `wl factory next` |
| To work on what there is now, once | `wl factory` |
| To leave it looking for new tasks | `wl factory --watch` |
| To have it start with the computer | `wl factory service install` |
| To read what it did | `wl factory report` |
| To stop it, and start it again | `wl factory stop`, `wl factory start` |

## In your client

It is made for a terminal, because it goes on when no client is open. In a client, you can ask about it:

```text
Run wl factory report. What did it finish last night, and what waits for me?
```

## In a terminal

It needs [a queue](../../guides/queue.md) and [a policy](../../guides/policy.md).

**What is next:**

```text
$ wl factory next
1. 31  Invoices show the month as a number: place 1 in the queue
Not now:
  32  Show the time of a payment: of kind feature, which is not a kind of work, and the policy
      covers fix
```

**One pass:**

```text
$ wl factory
Factory stopped. Nothing else in the queue can start now.
- 31 Invoices show the month as a number: draft (40s, 11200 output tokens).
  Models: local-model with its default model (plan, build) 5.6k output tokens in 3 turns;
  local-model with its default model (review: correctness, guidelines, security, tests) 5.6k output
  tokens in 4 turns.
  Review rounds: 1. The last one reached the minimum of 8.
    Scores of the last one: correctness 10, security 10, guidelines 10, tests 10
  Why now: place 1 in the queue
  Pull request: https://github.com/example/dates/pull/1 (no checks)
  spec decided by policy policy-4c21d7. Checked spec
  7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f for tracker item 31.
  result decided by policy policy-4c21d7. Review by angles 10, 10, 10, 10, minimum 8. No person read
  the change. Passing attempt 1 for tree 9f2c41b07d6e58a3c1b4f0927ae6d85b3c7f1e02.
  Seen afterwards: its pull request.
Not now:
  32  Show the time of a payment: of kind feature, which is not a kind of work, and the policy
      covers fix
Nothing in the queue can start before a merge. Look first at:
  https://github.com/example/dates/pull/1, which frees 32
Total: 40s, 11200 output tokens.
Models: local-model with its default model (plan, build) 5.6k output tokens in 3 turns; local-model
with its default model (review: correctness, guidelines, security, tests) 5.6k output tokens in 4
turns.
Checking main before anything new starts.
invoices-show-month-as-number, plan. Usually: not enough to compare yet (no plans with local-model
and its default model, and it takes 5)
invoices-show-month-as-number, build. Usually: not enough to compare yet (no builds of normal
difficulty with local-model and its default model, and it takes 5)
invoices-show-month-as-number, review from 4 angles, round 1 of 3.
  correctness  local-model with its default model
  security     local-model with its default model
  guidelines   local-model with its default model
  tests        local-model with its default model
  second look  local-model with its default model
```

**What it did:**

```text
$ wl factory report
Factory stopped. Nothing else in the queue can start now.
- 31 Invoices show the month as a number: draft (40s, 11200 output tokens).
  Models: local-model with its default model (plan, build) 5.6k output tokens in 3 turns;
  local-model with its default model (review: correctness, guidelines, security, tests) 5.6k output
  tokens in 4 turns.
  Review rounds: 1. The last one reached the minimum of 8.
    Scores of the last one: correctness 10, security 10, guidelines 10, tests 10
  Why now: place 1 in the queue
  Pull request: https://github.com/example/dates/pull/1 (no checks)
  spec decided by policy policy-4c21d7. Checked spec
  7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f7be1c09f for tracker item 31.
  result decided by policy policy-4c21d7. Review by angles 10, 10, 10, 10, minimum 8. No person read
  the change. Passing attempt 1 for tree 9f2c41b07d6e58a3c1b4f0927ae6d85b3c7f1e02.
  Seen afterwards: its pull request.
Not now:
  32  Show the time of a payment: of kind feature, which is not a kind of work, and the policy
      covers fix
Nothing in the queue can start before a merge. Look first at:
  https://github.com/example/dates/pull/1, which frees 32
Total: 40s, 11200 output tokens.
Models: local-model with its default model (plan, build) 5.6k output tokens in 3 turns; local-model
with its default model (review: correctness, guidelines, security, tests) 5.6k output tokens in 4
turns.
```

`wl factory stop` stops after the step that is running. Nothing is lost, and `wl factory start` lets it go on. With
`--now` it ends that step too, and the step begins again later.

## Options

<!-- generated: options -->

### wl factory

Look once at the queue, and take what the policy allows as far as it can go.

```text
wl factory [--parallel <n>] [--client <id>] [--model <id>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--parallel <n>` | How many tasks at the same time. Without it, factory-parallel. | Your computer or your plan can do more, or less |
| `--client <id>` | The client for this time. Without it, the one of your settings. | Another client does this kind of work better |
| `--model <id>` | The model for this time. Without it, the one of your settings. | This piece of work needs a better model, or a cheaper one |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/factory@1`.

### wl factory --watch

Look again every few minutes, until the policy ends or the limits of the day are spent.

```text
wl factory --watch [--interval <minutes>] [--parallel <n>] [--client <id>] [--model <id>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--watch` | Look again, instead of only once. | You leave it on |
| `--interval <minutes>` | The minutes between two looks. Without it, factory-interval. | Tasks arrive often, or almost never |
| `--parallel <n>` | How many tasks at the same time. Without it, factory-parallel. | Your computer or your plan can do more, or less |
| `--client <id>` | The client for this time. Without it, the one of your settings. | Another client does this kind of work better |
| `--model <id>` | The model for this time. Without it, the one of your settings. | This piece of work needs a better model, or a cheaper one |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/factory@1`.

### wl factory --watch --stay

Do not end either when the limits of the day are spent. For a service.

```text
wl factory --watch --stay [--interval <minutes>] [--parallel <n>] [--client <id>] [--model <id>]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--watch` | Look again, instead of only once. | Always in this form |
| `--stay` | Wait for the next day, or for a new policy, instead of ending. | It should still be there tomorrow, with the limits of another day |
| `--interval <minutes>` | The minutes between two looks. Without it, factory-interval. | Tasks arrive often, or almost never |
| `--parallel <n>` | How many tasks at the same time. Without it, factory-parallel. | Your computer or your plan can do more, or less |
| `--client <id>` | The client for this time. Without it, the one of your settings. | Another client does this kind of work better |
| `--model <id>` | The model for this time. Without it, the one of your settings. | This piece of work needs a better model, or a cheaper one |

### wl factory next

Say what the next look would take, and why. It starts nothing.

```text
wl factory next [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/factory-next@1`.

### wl factory accept

Read a task of somebody that queue-authors leaves out, and let the factory take it.

```text
wl factory accept <task> [--preview] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--preview` | Show the task and what would run it, and accept nothing. | You want to see the task before you take it |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/factory-accept@1`.

### wl factory report

Tell what the factory did, and what waits for you.

```text
wl factory report [--since <date>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--since <date>` | From this day, as in 2027-01-31. Without it, everything. | You only want last night |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/factory@1`.

### wl factory stop

Take nothing new. What is at work ends first, or at once with --now.

```text
wl factory stop [--now] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--now` | End what is at work too, in ten seconds at most. | You need the machine now, or a task does something that you did not expect |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/factory@1`.

### wl factory start

Take work again after a stop or a pause.

```text
wl factory start [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/factory@1`.

### wl factory service

Say whether the service that keeps the factory at work is running.

```text
wl factory service [status] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/factory-service@1`.

### wl factory service install

Keep the factory at work after you close the terminal or restart.

```text
wl factory service install [--interval <minutes>] [--parallel <n>] [--client <id>] [--model <id>]
                           [--apply] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--interval <minutes>` | The minutes between two looks. Without it, factory-interval. | Tasks arrive often, or almost never |
| `--parallel <n>` | How many tasks at the same time. Without it, factory-parallel. | Your computer or your plan can do more, or less |
| `--client <id>` | The client for this time. Without it, the one of your settings. | Another client does this kind of work better |
| `--model <id>` | The model for this time. Without it, the one of your settings. | This piece of work needs a better model, or a cheaper one |
| `--apply` | Do it. Without it, wl only shows what it would do. | You read what it would do |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/factory-service@1`.

### wl factory service remove

Stop that service and remove its file.

```text
wl factory service remove [--apply] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--apply` | Do it. Without it, wl only shows what it would do. | You read what it would do |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/factory-service@1`.

### wl factory service check

Prove that the client works without a terminal, as the service needs.

```text
wl factory service check [--client <id>] [--model <id>] [--json]
```

| Option | What it does | When you want it |
| --- | --- | --- |
| `--client <id>` | The client for this time. Without it, the one of your settings. | Another client does this kind of work better |
| `--model <id>` | The model for this time. Without it, the one of your settings. | This piece of work needs a better model, or a cheaper one |
| `--json` | Print one object for a script. | A script reads it |

`--json` prints `wholeloop/factory-service-check@1`.

<!-- end: options -->

## How it ends

<!-- generated: codes -->

| Code | What it means | What to do |
| --- | --- | --- |
| 0 | It was done. | Go on |
| 1 | Something could not be ended. The service is not running, or the client does not work without a terminal. | Look at what the message names. For the service, run `wl factory service check`, which says which of the two it is |
| 2 | It was not called as it should. The message has the form that fits. | Look at the form that the message shows |
| 3 | It could not start: something has to come first, and the message says what. | Do what the message says first, then run it again |
| 4 | A fault of `wl`. | [Tell us](../../../CONTRIBUTING.md), with what `wl doctor` prints |

<!-- end: codes -->

**Related:** [Take tasks from a tracker](../../guides/queue.md) · [Leave it running](../../guides/away.md) ·
[What the factory does](../factory.md)

<!-- navigation: npm run docs writes it -->

---

[← wl run](run.md) · [All the pages](../../pages.md) · [wl answer →](answer.md)
