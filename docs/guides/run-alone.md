<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Run one change from a terminal**

# Run one change from a terminal

> **In short.** You write one command and do something else. `wl` calls the model of your client for each step, runs the
> checks and goes on. It stops at the first decision that is yours.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Start it](#start-it)
- [Answer it](#answer-it)
- [Look at it meanwhile](#look-at-it-meanwhile)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

You know what you want, and a conversation would only make you wait. For example, you approved a plan in the morning and
want it built while you have lunch.

**Stay in your client** when the idea is still open. There you think with the model. Here nobody answers its questions
until you come back.

- A [policy](policy.md) for this repository, because it has the limits of what runs without you. `wl policy grant --until
  draft` is the smallest one: the plan and the result stay yours, and the run stops at each of them.
- The client that works. `wl config set run-client opencode --user` chooses it, or `--client` for one run.

## Start it

```sh
wl run clear-dates
wl run --idea "Show dates as day, month and year" --type fix
```

The first line goes on with a change that exists, and the second one starts it from an idea.

It plans, builds, reviews and opens the draft. Each time that it needs the model, it gives it one piece of work, which
we call a *turn*. After each turn, `wl` reads its own records to know what really happened. This run stops at the spec,
which a person started and approves:

```text
$ wl run clear-dates
clear-dates: none.
- plan: plan.checked (local-model with its default model in agent-docker, 40s, 1400 output tokens).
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

Your answer goes to the same conversation. It never approves a text that you had not been shown. When a stop needs
something else, such as a sign-in or a larger limit, correct it and run `wl run <slug>` again.

## Look at it meanwhile

`wl status` says which step it is in, and `wl log <slug>` tells each turn. Your own checkout stays free, because the run
works in a folder of its own.

If the computer restarts, `wl run <slug>` [goes on where it was](recover.md).

## Situations that you will meet

**You planned in your client, and want the rest here.** Approve the plan there, then `wl run <slug>`. The record is the
same, so nothing is lost on the way. It also works the other way round: a run that stopped goes on with
`/wl-build <slug>`.

**It stops at every step.** That is what it does when the policy names no points: at the plan, and at the result if your
[approvals](../reference/settings/approvals.md) ask for it. `wl config set approvals spec` leaves only the first one. A
[policy](policy.md) can take both.

**You close the terminal by mistake.** Run the same command again. It [goes on from the last step](recover.md).

**You have five changes, and not one.** Give them to [the factory](queue.md). It takes one after another and tells you
only when it needs you.

## Questions

**Does it use my subscription?** It calls the client that you have, with its sign-in. What it costs is what that client
costs you. [`wl cost`](costs.md) says how much each step used.

**Can it work while I use the repository?** Yes. It has its own folder and its own branch.

**What can the model do there without me?** Less than in your client: only what a step needs.
[What a turn may do](../reference/turns.md) has the list.

| When it says | Do this |
| --- | --- |
| `The … needs …, which is not on your PATH.` | Install that client, or choose another one |
| `A command in this run was refused. Stop the turn.` | The model tried something that [a turn cannot do](../reference/turns.md). Read what in `wl log <slug>` |
| `The policy allows … attempts.` | They are used. Look at the failures, and grant more if it makes sense |
| `Policy … expired.` | Give it more days with `wl policy extend` |

**Related:** [Give a policy](policy.md) · [Answer what it asks](answer.md) · [`wl run`](../reference/commands/run.md)

<!-- navigation: npm run docs writes it -->

---

[← Give a policy and try it first](policy.md) · [All the pages](../pages.md) · [Limit what a turn can reach →](isolation.md)
