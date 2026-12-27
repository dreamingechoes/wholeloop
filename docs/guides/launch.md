<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Follow a launch**

# Follow a launch

> **In short.** Between one decision and the next, `wl` can draw the numbers of a change where your team already looks,
> and show the errors that appeared with it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Put the numbers on a board](#put-the-numbers-on-a-board)
- [See the new errors](#see-the-new-errors)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

A change reaches more people for some days, and others ask you how it goes. You want to answer with a link.

You need:

- The change has a [measurement plan](../reference/documents.md#a-measurement-plan).
- For the board, a tool that can create one. Without it, `wl` writes the board as a page of text.

## Put the numbers on a board

```sh
wl learn launch-newsletter --board
wl learn launch-newsletter --board --create
```

The first line shows the board and creates nothing. The second one creates what you read.

It has a chart for each metric with its baseline and its target, the guardrails apart, a mark for each step of the
rollout and the days when somebody decides. It comes from the approved plan, without a model.

Bind `board.publish` to say [how it is created](../extending/board.md). When a person creates it, give its address with
`wl learn <slug> --board --at <url>`. Only you can create a board. `wl` says when it is behind, and the same two
commands bring it up to date.

## See the new errors

A metric answers a question that somebody asked before the release. An error tracker sees what nobody thought of. Bind
[`errors.read`](../extending/errors-and-signals.md#read-new-errors), and `wl rollout` and `wl learn` show the ones that
were first seen after the change reached people:

```text
New errors since 2027-01-11 (observed), with their text quoted from the tracker:
  E-412  "TypeError: price is undefined"         38 times, 12 people  cart/total.js *
  E-415  "Timeout reading the delivery options"  3 times, 3 people    delivery/options.js
* This change touched that file. It is a hint, and not the cause.
Seen before: 6 errors, not shown.
```

| You want to | Command |
| --- | --- |
| See them at any moment | `wl learn <slug> --errors` |
| Leave out one that is not from this change | `wl learn <slug> --error <id> --known --note "<why>"` |
| Correct one | `wl plan start <fix> --type fix --after <slug> --error <id>` |

They inform and do not block. If a new one appears after your answer, `wl` names it and asks again. Write a guardrail
for a limit that has to hold.

## Situations that you will meet

**There is an error that you do not know.** Look at whether it says that this change touched that file. It is a hint,
and not a proof. Correct it as [a change of its own](../steps/plan.md), or say that it was known.

**The board has empty charts.** Nobody writes that event yet, or it has another name. The names come from the plan.

**Your tool cannot make boards from a program.** `wl learn <slug> --board` prints it as text. Paste it where your team
reads, and give its address with `--at`.

## Questions

**Does it replace our dashboard?** No. It adds one board for this change, with the numbers that the plan promised and
the days on which somebody decides.

**Can I have the errors without a board?** Yes. Each one is connected by itself.

| When it says | Do this |
| --- | --- |
| `Only the person decides to create or update a board. …` | Run it yourself, in your terminal or in the session of your client |
| `Only the person decides to start a fix from an error. …` | The same. Anybody can write the text of an error |

**Related:** [Release a change](../steps/release.md) · [Create a board](../extending/board.md) ·
[Read errors](../extending/errors-and-signals.md#read-new-errors)

<!-- navigation: npm run docs writes it -->

---

[← Send the proof of a change](proof.md) · [All the pages](../pages.md) · [Know what a step costs →](costs.md)
