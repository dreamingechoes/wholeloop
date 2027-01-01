<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **What we have measured**

# What we have measured

What we know about the results of this way of working, with the numbers that went against us and with what none of them can say.

<!-- contents: npm run docs writes them -->
## Table of contents

- [In one paragraph](#in-one-paragraph)
- [A client alone](#a-client-alone)
- [Reading what is finished](#reading-what-is-finished)
- [A reader has to show it](#a-reader-has-to-show-it)
- [Since then](#since-then)
- [What these numbers cannot say](#what-these-numbers-cannot-say)
<!-- end of the contents -->

## In one paragraph

We promise the way: each phase happens, in its order, and `wl` decides from what it recorded. **We do not promise better code than your client writes alone**, because we have not seen it. The numbers are small, they come from few models, and a new model can change them in a month.

## A client alone

These changes were made by a client without `wl`. They say how good the starting point is.

| What it did | How many were right |
| --- | --- |
| Small and medium tasks | 21 of 24. In two of the three misses, the task itself was partly to blame |
| Real changes in a large project, where the model said that it had finished | 5 of 9. Three did not do what was asked, and one is in doubt |

The second row is the reason for the [quality assurance phase](../steps/qa.md). The tests of those changes passed. Whoever misunderstands a criterion writes the same mistake in its test.

## Reading what is finished

We gave eight of those nine changes to readers who did not know the answer: the five right ones and the three wrong ones. Each way of reading ran with its own copies.

| Who read | One plain review | One reader for each criterion |
| --- | --- | --- |
| A larger model, only the three wrong changes | Found 1.3 of them on average | Found 2, for four times the tokens |
| A small model, the first time | Found none | Found none, for seven times the tokens |
| The same small model, on another day | Found one in one of its three tries | Found 1 |

The small model also stopped right changes: 2.3 and 3.3 of the five on average with a plain review, and four with a reader for each criterion. Some of those stops named a real defect that nobody had seen, so not all of them were mistakes. The larger model did not read the right ones, and we cannot say how many it would have stopped.

An earlier measurement looked at the [review by angles](../guides/angles.md): four readers found the same six defects as one, for almost four times the tokens.

So more readers cost more, and we have not seen that they give better code. That is why the [light flow](settings/reviews.md#choose-a-flow) is the default, and the full one is a choice.

## A reader has to show it

We set a rule before each of two trials of the quality assurance phase, with those eight changes and a small model. **Neither trial passed.**

- **When a reader could send work back with its word**, most of the right changes were stopped.
- **When it had to show a command that fails**, no right change was held by mistake. But the three known failures were missed, or found only in part.

The second one is what `wl` does now. It makes a wrong stop rare, and it does not find everything. That is why the phase is off until you ask for it.

## Since then

The phase read changes of wholeloop itself, with a small model, before their merge:

| Change | Demonstrated failures | Held by mistake | Output tokens | Time |
| --- | --- | --- | --- | --- |
| One with 12 criteria | 1, and it was right | 0 | 31,486 | 372 s |
| The same one, corrected | 0 | 0 | 23,487 | 273 s |
| One with 7 criteria | 0 | 0 | 47,630 | 469 s |
| Another one with 7 | 0 | 0 | 33,775 | 370 s |

A whole run in an invented project, from the idea to the draft, took 404 seconds and 19,515 output tokens with one small model. Quality assurance and review were half of it. That change was right at the first attempt, so it does not show how a real model corrects a failure.

## What these numbers cannot say

- **Whether a change made with `wl` is better or worse** than one made without it. `wl` did not take the tasks of the first table.
- **How often a reader finds a mistake.** Eight selected changes are too few, and three wrong ones are fewer.
- **What happens with your model and your project.** Yours may do better or worse.
- **What a person would have found.** Nobody measured that.

[`wl cost`](../guides/costs.md) has the numbers of your own changes, and [`wl learn`](../steps/learn.md) what they did. They are worth more than ours.

<!-- navigation: npm run docs writes it -->

---

[← How a review is scored](reviews.md) · [All the pages](../pages.md) · [How a result is measured →](measures.md)
