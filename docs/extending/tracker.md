<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Connect a tracker**

# Connect a tracker

> **In short.** Any tracker can give tasks to the factory. You write a command that prints them, and others, if you
> want, to read one again, to move its card and to leave a comment.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Walk through the tracker recipe](#walk-through-the-tracker-recipe)
- [Read tasks from another place](#read-tasks-from-another-place)
- [Read one task again](#read-one-task-again)
- [Move the cards of another tracker](#move-the-cards-of-another-tracker)
- [Send a comment only once](#send-a-comment-only-once)
- [Publish slices to another tracker](#publish-slices-to-another-tracker)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

Your tasks are in a place without a recipe. [The list of recipes](recipe.md#every-part-of-the-work) has the usual ones,
and applying one takes a minute.

Only the first command is necessary. Write it, look at the result with `wl factory next`, and add the others when you
miss them.

## Walk through the tracker recipe

The [GitHub issues recipe](../../recipes/github-issues/recipe.json) detects `gh` on PATH. It declares
`tasks.queue` as a command returning open labelled issues with the number, title, body, URL, author and who has them.
The factory builds what those fields say. The separate `tasks.comment`
binding takes its arguments from `WHOLELOOP_TASK_ID` and `WHOLELOOP_TASK_COMMENT`, reads the
comment text from stdin, and can send it only under an explicit comment grant.

`wl config detect` proposes an unbound recipe. `wl config apply github-issues` records the bindings
when the person chooses them. See the [factory guide](../guides/queue.md#connect-the-place-where-the-tasks-are).

## Read tasks from another place

The factory reads its tasks from the command of `tasks.queue`, so any tracker with a command line or an
API can be a queue:

```text
wl config bind tasks.queue command "./scripts/tasks"
```

The command prints a JSON list, or one JSON object for each line with `{"complete": true}` in the last one. That
line says that no other is missing: half a queue looks like a whole one, so `wl` takes nothing from it. The command
ends with another code than 0 when the tracker cannot be read, because an empty list means that there is nothing to do.

| Field | Needed | What it says |
| --- | --- | --- |
| `id` | Yes | A name that never changes, with letters, digits and `. _ / -`. `number` is taken too, as `gh` prints it |
| `title` | Yes | What the work is called |
| `body` | Yes | Its text, with the acceptance criteria. It can be empty |
| `url` | No | Its page. Commits and pull requests link it |
| `priority` | No | A name of `queue-priorities`, or a number where 1 goes first |
| `position` | No | A number, its place in the column or the list |
| `createdAt` | No | An ISO date |
| `blockedBy` | No | The ids of what has to be finished before. Leave out what is finished already |
| `assignees` | No | A list of names, or of objects with a `login`. The factory leaves an item that somebody has, unless `queue-assigned` is `take` |
| `author` | No | The account that opened it, as a name or an object with a `login`. Without one, the factory only starts the task when [`queue-authors`](../guides/queue.md#say-whose-tasks-count) is `anyone` |
| `type` | No | The kind of work, such as `fix`. A `Type:` line in the text goes first |

For example, a tracker that prints `KEY`, `NAME`, `TEXT` and a level from 1 to 4 needs only another shape:

```sh
example-tracker list --state ready --json | node -e '
const cards = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
console.log(JSON.stringify(cards.map((card, position) => ({
  id: card.KEY,
  title: card.NAME,
  body: card.TEXT,
  priority: card.LEVEL,
  blockedBy: card.WAITS_FOR.filter(({ done }) => !done).map(({ KEY }) => KEY),
  position,
}))))
'
```

A task without its `id`, its `title` or its `body` is set aside and named, and so are two with the same `id` or the same
`url` and another text. What waits for it waits, and the rest keeps its order. It comes back once it can be read.

An optional field that cannot be read does not count, and the report names it. The exception is
`blockedBy`: the item stays until it is a list of ids. `wl factory next` shows the result without
starting anything.

The [github-milestone](../../recipes/github-milestone/recipe.json) and
[github-column](../../recipes/github-column/recipe.json) recipes work in this way. They take `priority: high`
and `type: fix` from the labels, and what an issue is blocked by from GitHub. The milestone one needs a `gh`
that knows the `blockedBy` field.

The [markdown-list](../../recipes/markdown-list/recipe.json) recipe is for a person without a tracker. The
indented lines under a task are its text:

```markdown
- [ ] Trim titles in the export
  Type: fix
  Priority: high

  ## Acceptance criteria
  - [ ] A title with repeated spaces is exported with one
- [ ] Show the total in the summary
  Type: feat
  After: Trim titles in the export
```

The id of a task comes from its title, so a changed title is a new task. Tick the box when it is merged.

## Read one task again

A task can change while `wl` works on it. Before it publishes and before it merges, `wl` reads the task once more, and
[stops when nobody wants the change as it was](../reference/factory.md#when-it-reads-a-task-again). A queue
often lists only what is ready to start, so a task that is not in it can still be open. This command reads one task,
wherever its card is:

```text
wl config bind tasks.item command "./scripts/task"
```

It gets the `id` of the task in `WHOLELOOP_TASK_ID` and its page in `WHOLELOOP_TASK_URL`, and prints one JSON object
with the fields of the queue and one more:

| Field | Needed | What it says |
| --- | --- | --- |
| `state` | Yes | `open` or `closed`. A task that somebody discarded is closed too |
| `card` | No | Where its card is: the name of its column, or a list with the names of its labels |

With the tracker of the example above, whose cards say if they are finished:

```sh
example-tracker show "$WHOLELOOP_TASK_ID" --json | node -e '
const card = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
console.log(JSON.stringify({
  id: card.KEY,
  title: card.NAME,
  body: card.TEXT,
  state: card.FINISHED ? "closed" : "open",
  card: card.COLUMN,
}))
'
```

Print the text and the link in the same way as the queue does, because `wl` compares both. The command ends with another
code than 0 when the task cannot be read, and with 0 and no output when there is no such task.

`wl` also reads the task after it made it or moved its card, to
[see that it is as it was asked](../guides/away.md#see-that-each-action-had-its-effect). Without `card`, it cannot see
where a card is, and says so.

Every recipe that has a queue brings this command, and a policy keeps the one that you had
when you granted it.

## Move the cards of another tracker

The command of `tasks.move` puts a card where its work is, with the
[names that you gave to the states](../guides/queue.md#move-the-cards-of-your-board):

```text
wl config bind tasks.move command "./scripts/move-card"
```

| Variable | What it has |
| --- | --- |
| `WHOLELOOP_TASK_ID` | The `id` of the item |
| `WHOLELOOP_TASK_URL` | Its page, or nothing |
| `WHOLELOOP_TASK_STATE` | `taken`, `waiting`, `review`, `done` or `returned` |
| `WHOLELOOP_TASK_TO` | Your name for that state |
| `WHOLELOOP_TASK_FROM` | The last name that `wl` gave to the card. Empty the first time |

It ends with one of these codes:

| Code | What it means |
| --- | --- |
| 0 | The card is in its new place, also when it was there before |
| 3 | A person moved it, so the command left it alone. Its last line can say where it is |
| Another one | It could not be moved. `wl` tries again on the next pass |

For example, for a tracker with a command line:

```sh
#!/bin/sh
now=$(example-tracker show "$WHOLELOOP_TASK_ID" --field state) || exit 1
[ "$now" = "$WHOLELOOP_TASK_TO" ] && exit 0
if [ "$now" != "${WHOLELOOP_TASK_FROM:-Ready}" ]; then
  echo "it is in $now"
  exit 3
fi
example-tracker move "$WHOLELOOP_TASK_ID" "$WHOLELOOP_TASK_TO"
```

## Send a comment only once

The command of `tasks.comment` gets the text in `WHOLELOOP_TASK_COMMENT`, the task in `WHOLELOOP_TASK_ID` and
`WHOLELOOP_TASK_URL`, and in `WHOLELOOP_TASK_KEY` a word that is the same each time for the same comment. When `wl` is
interrupted while it sends one, nobody knows if it arrived, so it does not send it again.

A command that looks for the key first can do better. It ends with 0 when the comment is there already:

```sh
#!/bin/sh
example-tracker comments "$WHOLELOOP_TASK_ID" | grep -qF "$WHOLELOOP_TASK_KEY" && exit 0
example-tracker comment "$WHOLELOOP_TASK_ID" --text "$WHOLELOOP_TASK_COMMENT

$WHOLELOOP_TASK_KEY"
```

Say that it does with `--repeatable`, and grant the policy again. Then a comment whose answer was lost is sent once
more:

```text
wl config bind tasks.comment command "./scripts/comment" --repeatable
```

Here `Ready` is the state of the tasks in the queue. Compare before you move, because a card that somebody moved
says something that `wl` does not know.

## Publish slices to another tracker

`wl plan publish <initiative>` creates a milestone and its issues on the code host. Bind
`tasks.track` to send the slices to another tracker instead:

```text
wl config bind tasks.track command "./scripts/track-task"
```

`wl` runs the command once for each slice, after the person approved the preview:

- `WHOLELOOP_TASK_FILE` is a Markdown file whose first line is the title.
- `WHOLELOOP_TASK_KEY` is the same in every attempt. Use it to find an item that already exists,
  because a retry or a changed slice runs the command again with the same key.
- The last line that the command prints must be the link of the item. A command that fails or prints
  no link is not recorded, and the next run repeats it.

There is no milestone in this case, and `wl` cannot see what the team edited there. A command that
creates issues in the same repository can print their links, and then a slice closes its issue.

With a client tool, a repository skill or a person as the channel, `wl` writes the files, prints where
they are and records them as prepared, not as created.

The task that follows a decision, after [learning from a change](../steps/learn.md), goes through the same point. There
a tool can have `{task-key}`, `{task-file}` and `{task-body}` in its arguments.

## Situations that you will meet

**A task appears twice.** Its `id` changes from one time to another. Use the number that the tracker gives, and never
the place in the list.

**It takes tasks that are not ready.** Let the command print only the ones that are: a column, a label or a state. It is
easier than explaining it to a model.

**It stops because of the author.** Your tracker is not the one of your code host, so `wl` cannot know who can write.
Say whose tasks count with [`queue-authors`](../guides/queue.md#say-whose-tasks-count).

**The tracker is slow or fails sometimes.** End with an error. The factory waits, tries again and does nothing in the
meantime.

## Questions

**In which language do I write it?** In any. `wl` only looks at what it prints and at how it ends.

**Does it need to write in the tracker?** No. Without the commands that move and comment, it only reads.

**Related:** [Take tasks from a tracker](../guides/queue.md) · [Write a recipe](recipe.md)

<!-- navigation: npm run docs writes it -->

---

[← Connect the tools of a project](project-tools.md) · [All the pages](../pages.md) · [Connect metrics and flags →](metrics-and-flags.md)
