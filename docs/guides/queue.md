# Take tasks from a tracker

Have the work of your tracker done in the order that you choose, and shown there.

<!-- contents: npm run docs writes them -->
- [Take work from a tracker](#take-work-from-a-tracker)
- [Say whose tasks count](#say-whose-tasks-count)
- [Choose which task goes first](#choose-which-task-goes-first)
- [Show the work on your board](#show-the-work-on-your-board)
- [Look at the task again before others see the work](#look-at-the-task-again-before-others-see-the-work)
<!-- end of the contents -->

## Take work from a tracker

Bind `tasks.queue` to a command that prints a JSON list or one JSON object per
line. Items carry `id`, `title`, `body` and an HTTP link in `url`, which a list without pages can leave
out. A recipe binds the command for a common place:

| Where the tasks are | Recipe |
| --- | --- |
| The open issues with the label `wl-autonomous` | `wl config apply github-issues` |
| The open issues of a milestone | `wl config apply github-milestone --value milestone="Version 2"` |
| A column of a GitHub project | `wl config apply github-column --value owner=example --value project=3 --value column=Todo` |
| A Markdown list in the repository | `wl config apply markdown-list --value file=TODO.md` |

Each one is only a command, so you can edit it. The [extending guide](../extending/tracker.md#read-tasks-from-another-place)
shows how to read another tracker, and what the Markdown list looks like.

Give each item written acceptance criteria. Put what is not decided yet under an `Open questions`
heading, one question for each list item or paragraph:

```markdown
## Open questions
- Which text replaces an empty title?
```

A policy does not approve the spec of that item until you have answered while it was being planned.
The run waits for you with the questions, also when the model tried to approve without asking. An
empty section or `None` leaves nothing open, and you can always approve the spec yourself. `wl` knows
that you answered, not whether the answer covers every question. A decision that is only missing
from the description still depends on the model noticing it.

The run slug comes from the title and the branch uses the repository’s naming pattern with the item number when available. A verified issue in the same repository adds `Closes #<number>` to the commit and pull request. Other tracker items are linked by URL. Use a `Type: fix` line when the
policy covers several kinds. An initiative item can name its existing plan with
`Initiative: <slug>` and `Slice: <slug>`.

Grant the policy after choosing the queue. For example, use `wl policy grant --until draft --points
spec --runs 3`. Run `wl factory` to take untaken items in their own worktrees. Use `--parallel <n>`
to set the maximum concurrent runs up to the daily allowance.

Work that needs an answer stays available for the person, and intake moves on to the next item.
Dropping a run or closing its pull request without a merge lets the factory take the labelled item
again, with a new slug linked to the earlier run. Its old branch and worktree remain for the person.

A merged item needs a new tracker item. If a token or time limit stops a run, the report breaks down
recorded turns by step, including refusals. Review the limit with `wl policy grant` or open an
already committed build with `wl pr <slug>` from your own terminal.

## Say whose tasks count

The text of a task decides what is built. It can also have a command, as in `checked by command "…"`, that `wl` runs on
this computer. So with nobody there, the factory only starts the tasks of people that you trust. A label is not enough,
because on most hosts whoever opened a task can change its text afterwards.

```sh
wl config set queue-authors ada,grace
```

| Value of `queue-authors` | Whose tasks the factory starts |
| --- | --- |
| `writers` | The accounts that can write to the repository. The code host says which ones. This is the default |
| Names, separated by commas | Those accounts, as the tracker names them |
| `anyone` | Every task of the queue |

- **Another tracker needs a value.** The code host cannot say who writes there, so `wl policy grant` asks for one first. For
  a Markdown list of the repository it is `anyone`, because whoever writes in it can already write in the project. Choose
  names when customers can open tasks with a form or an e-mail.
- **A policy keeps the value that it was given with.** You read it before you say yes, and a wider one needs a new grant.
- **A team can set it with `--shared`.** Your own value then only makes it stricter.
- **It is looked at again** [before others see the work](#look-at-the-task-again-before-others-see-the-work).
- **Only the factory asks.** A task that you start yourself goes on, and its plan names whoever opened it when that account
  cannot write. The tasks that `wl` makes of signals, routines and goals have their own rules.

The tasks of other people wait, and you hear about each one once:

```text
$ wl factory next
1. 41  Collapse repeated spaces: first in its column
Not now:
  57  Show the price twice: opened by example-visitor, who cannot write to this repository
  Next: read it, and accept its text as it is now with wl factory accept 57.
```

`wl factory accept 57` shows the text and the commands that it would run, and asks you. It counts for that text only. When
the text changes, the task waits again. When the host does not say who can write, the task waits and the next pass asks.

## Choose which task goes first

The factory takes the items in the order in which the command prints them. To use the priorities of your
board, say what decides, in order:

```sh
wl config set queue-order priority,position,oldest
wl config set queue-priorities urgent,high,normal,low
```

| Value of `queue-order` | What goes first |
| --- | --- |
| `source` | What the command prints first. This is the default |
| `priority` | The highest `priority` of `queue-priorities`. A number is a place in that list, so 1 is the first |
| `position` | The lowest `position`, which is the place in the column or the list |
| `oldest` | The earliest `createdAt` |

An item without a field goes after those that have it. The order of the command settles what is left.

An item with `blockedBy` waits until each of those items is merged, or is on the integration branch when
the policy ends there. The slices of a published plan wait for each other in the same way and keep the
order of their plan, whatever their priority.

`wl factory next` shows what the next pass would take, and why, without changing anything. It works
before you grant a policy, so you can try an order first:

```text
1. 42  Trim titles in the export: priority high, first in its column
2. 57  Show the total in the summary: priority normal, waiting since 2027-01-04
Not now:
  48  Export in the background: waits for 42
  51  Rewrite the importer: of kind feat, and the policy covers fix
```

Follow-ups of open pull requests go before any item, and maintenance goes after all of them. The next pass
reads both, so they are not in this list. When nothing can start before a merge, `wl status` and the report
name the pull requests that free the most work.

## Show the work on your board

The factory can move the card of a task while it works on it, so the board says the truth. Give your names to
the states that you want to see, and allow it in the grant:

```sh
wl config set queue-states "taken=In progress,waiting=Needs you,review=In review"
wl policy grant --until draft --points spec,result --move
```

| State | When |
| --- | --- |
| `taken` | The factory starts the task, or goes on with it after your answer |
| `waiting` | It needs you |
| `review` | Its pull request is open |
| `done` | It was merged |
| `returned` | Its work was dropped, or its pull request was closed without a merge |
| `queued` | [A signal deserves it](signals.md#from-a-signal-to-a-task), and the task existed already |

A state without a name moves nothing. The recipes for GitHub have the command: `github-column` moves the card to
another column of its project, and `github-issues` and `github-milestone` change a label that already exists.
[Another tracker](../extending/tracker.md#move-the-cards-of-another-tracker) needs a command of yours, bound to `tasks.move`.

- **It has its own permission.** `--comment` does not cover it, and a changed command needs a new grant.
- **It never moves a card that you moved.** The report says where it is. Put it back, and it follows the work again.
- **A failed move does not stop the work.** The report names it, and the next pass sends the latest state only.
- **It looks at the card afterwards.** A command that ends well and moves nothing
  [is told to you once](away.md#see-that-each-action-had-its-effect).
- `wl` does not close the task. The pull request says `Closes`, or your tracker has its own rules.

An item that has somebody assigned stays in the queue, because that person has it. To take those too:

```sh
wl config set queue-assigned take
```

## Look at the task again before others see the work

Hours can pass between the moment when the factory takes a task and the one when its change is merged. `wl` reads the task
again before it opens or updates the draft, before it marks it ready, and at the moment of the merge:

| What it finds | What it does |
| --- | --- |
| The task is open and asks for the same | Goes on |
| It was closed | Stops and tells you. The work stays where it is |
| It has the same number and its link is of another place, as a task of another project has | Stops and shows both links. The project can be in the path, in a parameter or after the `#`. A link that only has another title, or its parameters in another order, is the same one |
| Somebody has it now who did not have it before, unless `queue-assigned` is `take` | Stops and names that person |
| Its acceptance criteria, or how it is measured, changed | Stops and shows the difference |
| Who opened it [does not count](#say-whose-tasks-count) now, or the text that you accepted changed | Stops and says who opened it |
| Another part of its text changed | Goes on, and the pull request has a note |
| It cannot be read now | Opens the draft with a note. It is not marked ready or merged, and the next pass tries again |

When it stops, you have two ways:

```text
trim-titles  Its task 31 changed after the factory took it. It was closed. Its pull request stays a draft.
    To go on with the work as it is, run wl answer trim-titles "go on".
    To leave it, run wl drop trim-titles "<why>": a task that is still in the queue is then taken again and planned from its new text.
```

After `go on`, it does not ask again about the same change, and the pull request says that you went on. If the task is as it was again, `wl run <slug>` goes on
without an answer, and a merge goes on at the next pass.

**A card that left the queue is not a closed task.** `wl` moves cards itself, and many queues list only what is ready to
start. The command of [`tasks.item`](../extending/tracker.md#read-one-task-again) reads one task wherever it is, and every recipe
with a queue brings it. Without that command, a task that is still in the queue counts as open. Of one that is not there,
nothing is known, so the policy does not merge it and tells you.

The grant keeps the command, like the one of the queue. A policy from before you bound it is still valid and reads only
the queue. Grant it again to use the command. If you use a recipe from an earlier version, apply it again first.

An attempt of a goal, the upkeep and a signal without a task have no text in a tracker, so nothing changes for them.

<!-- navigation: npm run docs writes it -->

---

[← Limit what a turn can reach](isolation.md) · [All the pages](../README.md) · [Merge with nobody there →](merge-alone.md)
