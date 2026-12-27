<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Take tasks from a tracker**

# Take tasks from a tracker

You will have the tasks of your tracker built one after another, in the order that you choose, and shown on your board.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Connect the place where the tasks are](#connect-the-place-where-the-tasks-are)
- [Say whose tasks count](#say-whose-tasks-count)
- [See what it would take](#see-what-it-would-take)
- [Start it](#start-it)
- [Move the cards of your board](#move-the-cards-of-your-board)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

- A [policy](policy.md) that you have tried. It says how far each task goes.
- Tasks with written acceptance criteria. For the others, see [when nobody will answer](questions.md).

## Connect the place where the tasks are

| Where they are | Recipe |
| --- | --- |
| The open issues with the label `wl-autonomous` | `wl config apply github-issues` |
| The open issues of a milestone | `wl config apply github-milestone --value milestone="Version 2"` |
| A column of a GitHub project | `wl config apply github-column --value owner=example --value project=3 --value column=Todo` |
| A Markdown list in the repository | `wl config apply markdown-list --value file=TODO.md` |
| Every open issue, or any other place | [A command of yours](../extending/tracker.md) that prints a list |

`wl` makes no label for you: `gh label create wl-autonomous`, and put it on the issues that it can take.

A task that `wl` can build looks like this:

```markdown
Type: fix

People read 2026-12-07 as the 12th of July.

## Acceptance criteria
- [ ] The month has its name — checked by test "the month has its name"

## Open questions
- Which month names, when the page is not in English?
```

With that text in `task.md`, this makes the issue on GitHub:

```sh
gh issue create --title "Invoices show the month as a number" --label wl-autonomous --body-file task.md
```

The spec keeps those criteria word for word. While there is something under `Open questions`, a policy does not approve it
and you are asked, so leave that part out when nothing is open.

## Say whose tasks count

The text of a task decides what is built, and it can have a command that runs on your computer. So the factory only starts
the tasks of people that you trust:

| `queue-authors` | Whose tasks it starts |
| --- | --- |
| `writers` | The accounts that can write to the repository. This is the default |
| Names, as in `ada,grace` | Those accounts of your code host or tracker, by their login |
| `anyone` | Every task of the queue |

A tracker that is not the one of your code host needs a value, because nobody else knows who writes there. A task of
somebody else waits, and `wl factory accept <id>` takes it after you read its text.

## See what it would take

```text
$ wl factory next
1. 31  Invoices show the month as a number: place 1 in the queue
Not now:
  32  Show the time of a payment: of kind feature, which is not a kind of work, and the policy
      covers fix
```

This changes nothing, and works before you give a policy too. Choose another order with two settings:

```sh
wl config set queue-order priority,position,oldest
wl config set queue-priorities urgent,high,normal,low
```

A task that another one blocks waits until that one is merged, and a task that somebody has assigned stays with that person
unless `queue-assigned` is `take`.

## Start it

```sh
wl config set review-minimum 8 --user
wl policy grant --until draft --points spec,result --review angles
wl factory
```

`wl factory` takes what it can, once. [Keep the factory running](factory.md) makes it stay.

`wl` reads each task again before others see the work. If somebody closed it or changed what it asks for, the work [stops for
you](../reference/factory.md#when-it-reads-a-task-again).

## Move the cards of your board

Say which column or label means what, and allow it in the grant:

```sh
wl config set queue-states "taken=In progress,waiting=Needs you,review=In review"
wl policy grant --until draft --points spec,result --review angles --move
```

| State | When |
| --- | --- |
| `taken` | It starts, or goes on after your answer |
| `waiting` | It needs you |
| `review` | Its pull request is open |
| `done` | It was merged |
| `returned` | It was dropped, or closed without a merge |

A state without a name moves nothing, and a card that you moved stays where you put it. `--comment` in the grant also lets
it leave one comment in each task.

## What can go wrong

| Message | What to do |
| --- | --- |
| `No task queue is bound here.` | Apply one of the recipes, then grant the policy |
| `Your queue is not the one of the code host, so wl cannot know whose tasks count.` | Set `queue-authors`, then grant it again |
| `The task bindings changed or were never granted.` | You changed the command of the queue. Read it and grant again |
| `The task queue needs a JSON list or one JSON item per line.` | Run the command by yourself. It prints something else |
| `Its task … changed after the factory took it.` | Look at the task. `wl answer <slug> "go on"` keeps the work as it is |

## Next

- [Keep the factory running](factory.md)
- [Merge with nobody there](merge-alone.md)

<!-- navigation: npm run docs writes it -->

---

[← Limit what a turn can reach](isolation.md) · [All the pages](../pages.md) · [Merge with nobody there →](merge-alone.md)
