<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Follow a launch**

# Follow a launch

You will see the numbers and the new errors of a change between one decision and the next, where your team already looks.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Put the numbers on a board](#put-the-numbers-on-a-board)
- [See the new errors](#see-the-new-errors)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

- The change has a [measurement plan](../reference/documents.md#a-measurement-plan).
- For the board, a tool that can create one. Without it, `wl` writes the board as a page of text.

## Put the numbers on a board

```sh
wl learn launch-newsletter --board
wl learn launch-newsletter --board --create
```

The first line shows the board and creates nothing. The second one creates what you read.

It has a chart for each metric with its baseline and its target, the guardrails apart, a mark for each step of the rollout
and the days when somebody decides. It comes from the approved plan, without a model.

Bind `board.publish` to say [how it is created](../extending/board.md). When a person creates it, give its address with
`wl learn <slug> --board --at <url>`. Only you can create a board. `wl` says when it is behind, and the same two commands
bring it up to date.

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

They inform and do not block. If a new one appears after your answer, `wl` names it and asks again. Write a guardrail for a
limit that has to hold.

## What can go wrong

| Message | What to do |
| --- | --- |
| `Only the person decides to create or update a board. …` | Run it yourself, in your terminal or in the session of your client |
| `Only the person decides to start a fix from an error. …` | The same. Anybody can write the text of an error |

## Next

- [Learn from a change](../steps/learn.md)
- [Turn what goes wrong into tasks](signals.md), for errors that do not belong to a release

<!-- navigation: npm run docs writes it -->

---

[← Send the proof of a change](proof.md) · [All the pages](../pages.md) · [Know what a step costs →](costs.md)
