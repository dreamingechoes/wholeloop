<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Answer a run**

# Answer a run

You will have a run that stopped going on with your answer.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [See what it asks](#see-what-it-asks)
- [Answer](#answer)
- [Choose the right answer](#choose-the-right-answer)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

Nothing. A run that needs you is parked: it keeps its work, gives its place to the next task and waits as long as you need.

## See what it asks

```text
$ wl status invoices-show-month-as-number
Waiting for your answer or decision
  invoices-show-month-as-number  planning  Should the month have its whole name? Next:
                                           wl answer invoices-show-month-as-number "<answer>" (for
                                           7m, 40s and 640 output tokens in 1 turn)
…
```

`wl status` without a name puts every run that waits first. `wl log <slug>` tells how it got there.

## Answer

```text
$ wl answer invoices-show-month-as-number "Yes, with its whole name"
Recorded your answer to: Should the month have its whole name?
No watch is running. Start one with wl factory --watch to resume it.
```

The factory goes on with it at its next pass, in the same conversation. Without a factory, this does the same and waits for
the result:

```sh
wl run invoices-show-month-as-number --reply "Yes, with its whole name"
```

## Choose the right answer

| It waits for | What to do |
| --- | --- |
| A question | Answer it in your words |
| Your approval of a spec | Read the file that it names. Say yes, or what to change |
| Your approval of a result | Look at the change, then answer `approve`, or say what to change |
| Something that you have to look at | `wl confirm <slug> "<criterion>" --note "<what you saw>"`, with `--not-met` when it is not so |
| A review that did not reach its minimum | [Give it more rounds, accept it or leave it](angles.md#hold-a-build-back-until-it-is-good-enough) |
| A change in its task | `wl answer <slug> "go on"` keeps the work. `wl drop` leaves it, and it is taken again from its new text |
| Its attempts are over | Read the failures with `wl log <slug>`. `wl build start <slug> --limit 5` gives it five in all, and you go on in your client. `wl run <slug>` also counts the attempts of the policy: [give it again](policy.md#see-what-it-did-and-end-it) first, with the same options and `--attempts 5` |
| A client without a sign-in | Open that client and sign in, or renew the variable that [its container](../extending/environments.md) receives. A factory goes on by itself, and without one, `wl run <slug>` |
| Another limit, or a failed setup | Words do not help. Do what the message says, then `wl run <slug>` |

## What can go wrong

| Message | What to do |
| --- | --- |
| `The factory did not take …, so no watch will resume it.` | Use `wl run <slug> --reply` |
| `… is not waiting for you.` | It went on already. Look with `wl status <slug>` |
| `… stopped for a cause an answer does not resolve: …` | Do what comes after `Next:`, then run it again |

## Next

- [Know what happened while you were away](away.md)
- [When nobody will answer](questions.md), to be asked less

<!-- navigation: npm run docs writes it -->

---

[← Let routines propose maintenance](maintenance.md) · [All the pages](../pages.md) · [Know what happened while you were away →](away.md)
