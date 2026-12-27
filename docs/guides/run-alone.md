<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Let a change go on alone**

# Let a change go on alone

You will have one change taken as far as its [policy](policy.md) allows, while you do something else.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Start it](#start-it)
- [Answer it](#answer-it)
- [Look at it meanwhile](#look-at-it-meanwhile)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

- A [policy](policy.md) for this repository. Without one, the run stops at each decision and waits for you.
- The client that works. `wl config set run-client opencode --user` chooses it, or `--client` for one run.

## Start it

```sh
wl run clear-dates
wl run --idea "Show dates as day, month and year" --type fix
```

The first line goes on with a change that exists, and the second one starts it from an idea.

It plans, builds, reviews and opens the draft, one turn of the model at a time. After each turn, `wl` reads its own records
to know what really happened. This is a run without a policy, which stops at the spec:

```text
$ wl run clear-dates
clear-dates: none.
- plan: plan.checked (local-model with its default model, 40s, 1400 output tokens).
The checked spec needs the person’s approval.
To approve: ~/.wholeloop/projects/dates-5b0e7c91d2/work/clear-dates/spec.md
Goal: Everybody reads the date of an invoice the same way.
Criteria:
1. The month has its name — checked by test "the month has its name"
Next: wl run clear-dates --reply "<answer>"
…
```

## Answer it

```sh
wl run clear-dates --reply "yes"
wl run clear-dates --reply "Write the month with its whole name"
```

Your answer goes to the same conversation. It never approves a text that you had not been shown. When a stop needs something
else, such as a sign-in or a larger limit, correct it and run `wl run <slug>` again.

## Look at it meanwhile

`wl status` says which step it is in, and `wl log <slug>` tells each turn. Your own checkout stays free, because the run
works in a folder of its own.

If the computer restarts, `wl run <slug>` [goes on where it was](recover.md).

## What can go wrong

| Message | What to do |
| --- | --- |
| `The … needs …, which is not on your PATH.` | Install that client, or choose another one |
| `A command in this run was refused. Stop the turn.` | The model tried something that [a turn cannot do](../reference/turns.md). Read what in `wl log <slug>` |
| `The policy allows … attempts.` | They are used. Look at the failures, and grant more if it makes sense |
| `Policy … expired.` | Give it more days with `wl policy extend` |

## Next

- [Take tasks from a tracker](queue.md)
- [When nobody will answer](questions.md)

<!-- navigation: npm run docs writes it -->

---

[← Give a policy and try it first](policy.md) · [All the pages](../pages.md) · [When nobody will answer →](questions.md)
