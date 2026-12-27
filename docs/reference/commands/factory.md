<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Commands](../commands.md) › **wl factory**

# wl factory

Take queued items through the repository policy.

<!-- contents: npm run docs writes them -->
## Table of contents

- [wl factory](#wl-factory)
- [wl factory --watch](#wl-factory---watch)
- [wl factory --watch --stay](#wl-factory---watch---stay)
- [wl factory next](#wl-factory-next)
- [wl factory accept](#wl-factory-accept)
- [wl factory report](#wl-factory-report)
- [wl factory stop](#wl-factory-stop)
- [wl factory start](#wl-factory-start)
- [wl factory service](#wl-factory-service)
- [wl factory service install](#wl-factory-service-install)
- [wl factory service remove](#wl-factory-service-remove)
- [wl factory service check](#wl-factory-service-check)
- [How it ends](#how-it-ends)
<!-- end of the contents -->

## wl factory

Look once at the queue, and take what the policy allows as far as it can go.

```text
wl factory [--parallel <n>] [--client <id>] [--model <id>] [--json]
```

| Option | What it does |
| --- | --- |
| `--parallel <n>` | How many tasks at the same time. Without it, factory-parallel. |
| `--client <id>` | The client for this time. Without it, the one of your settings. |
| `--model <id>` | The model for this time. Without it, the one of your settings. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/factory@1`.

```text
$ wl factory
Factory stopped. Nothing else in the queue can start now.
- 31 Invoices show the month as a number: none (40s, 640 output tokens).
  Models: local-model with its default model (plan) 640 output tokens in 1 turn.
  Why now: place 1 in the queue
  The plan turn ended without the required recorded progress. Next:
  wl run invoices-show-month-as-number --reply "<answer>"
Not now:
  32  Show the time of a payment: of kind feature, which is not a kind of work, and the policy
      covers fix
Total: 40s, 640 output tokens.
Checking main before anything new starts.
invoices-show-month-as-number, plan. Usually: not enough to compare yet (no plans with local-model
and its default model, and it takes 5)
```

## wl factory --watch

Look again every few minutes, until the policy ends or the limits of the day are spent.

```text
wl factory --watch [--interval <minutes>] [--parallel <n>] [--client <id>] [--model <id>] [--json]
```

| Option | What it does |
| --- | --- |
| `--watch` | Look again, instead of only once. |
| `--interval <minutes>` | The minutes between two looks. Without it, factory-interval. |
| `--parallel <n>` | How many tasks at the same time. Without it, factory-parallel. |
| `--client <id>` | The client for this time. Without it, the one of your settings. |
| `--model <id>` | The model for this time. Without it, the one of your settings. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/factory@1`.

## wl factory --watch --stay

Do not end either when the limits of the day are spent. For a service.

```text
wl factory --watch --stay [--interval <minutes>] [--parallel <n>] [--client <id>] [--model <id>]
```

| Option | What it does |
| --- | --- |
| `--watch` | Look again, instead of only once. |
| `--stay` | Wait for the next day, or for a new policy, instead of ending. |
| `--interval <minutes>` | The minutes between two looks. Without it, factory-interval. |
| `--parallel <n>` | How many tasks at the same time. Without it, factory-parallel. |
| `--client <id>` | The client for this time. Without it, the one of your settings. |
| `--model <id>` | The model for this time. Without it, the one of your settings. |

## wl factory next

Say what the next look would take, and why. It starts nothing.

```text
wl factory next [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/factory-next@1`.

```text
$ wl factory next
1. 31  Invoices show the month as a number: place 1 in the queue
Not now:
  32  Show the time of a payment: of kind feature, which is not a kind of work, and the policy
      covers fix
```

## wl factory accept

Read a task of somebody that queue-authors leaves out, and let the factory take it.

```text
wl factory accept <task> [--preview] [--json]
```

| Option | What it does |
| --- | --- |
| `--preview` | Show the task and what would run it, and accept nothing. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/factory-accept@1`.

## wl factory report

Tell what the factory did, and what waits for you.

```text
wl factory report [--since <date>] [--json]
```

| Option | What it does |
| --- | --- |
| `--since <date>` | From this day, as in 2027-01-31. Without it, everything. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/factory@1`.

```text
$ wl factory report
Factory stopped. Nothing else in the queue can start now.
- 31 Invoices show the month as a number: draft (40s, 11200 output tokens).
  Models: local-model with its default model (plan, build) 5.6k output tokens in 3 turns;
  local-model with its default model (review) 5.6k output tokens in 4 turns.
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
with its default model (review) 5.6k output tokens in 4 turns.
```

## wl factory stop

Take nothing new. What is at work ends first.

```text
wl factory stop [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/factory@1`.

## wl factory start

Take work again after a stop or a pause.

```text
wl factory start [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/factory@1`.

## wl factory service

Say whether the service that keeps the factory at work is running.

```text
wl factory service [status] [--json]
```

| Option | What it does |
| --- | --- |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/factory-service@1`.

## wl factory service install

Keep the factory at work after you close the terminal or restart.

```text
wl factory service install [--interval <minutes>] [--parallel <n>] [--client <id>] [--model <id>]
                           [--apply] [--json]
```

| Option | What it does |
| --- | --- |
| `--interval <minutes>` | The minutes between two looks. Without it, factory-interval. |
| `--parallel <n>` | How many tasks at the same time. Without it, factory-parallel. |
| `--client <id>` | The client for this time. Without it, the one of your settings. |
| `--model <id>` | The model for this time. Without it, the one of your settings. |
| `--apply` | Do it. Without it, wl only shows what it would do. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/factory-service@1`.

## wl factory service remove

Stop that service and remove its file.

```text
wl factory service remove [--apply] [--json]
```

| Option | What it does |
| --- | --- |
| `--apply` | Do it. Without it, wl only shows what it would do. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/factory-service@1`.

## wl factory service check

Prove that the client works without a terminal, as the service needs.

```text
wl factory service check [--client <id>] [--model <id>] [--json]
```

| Option | What it does |
| --- | --- |
| `--client <id>` | The client for this time. Without it, the one of your settings. |
| `--model <id>` | The model for this time. Without it, the one of your settings. |
| `--json` | Print one object for a script. |

`--json` prints `wholeloop/factory-service-check@1`.

## How it ends

| Code | What it means |
| --- | --- |
| 0 | It was done. |
| 1 | The service is not running, or the client does not work without a terminal. |
| 2 | It was not called as it should. The message has the form that fits. |
| 3 | It could not start: something has to come first, and the message says what. |
| 4 | A fault of `wl`. |

<!-- navigation: npm run docs writes it -->

---

[← wl run](run.md) · [All the pages](../../pages.md) · [wl answer →](answer.md)
