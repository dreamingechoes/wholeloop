# Know what happened while you were away

Hear from the factory without looking, and check that each action had its effect.

## See what happened while you were away

`wl status` starts with what needs you, and `wl log` tells what the factory did since you last
looked. For one item, `wl log <slug>` tells every turn with its model, time and tokens, what was
refused, your answers, the findings of a review and why the run stopped:

```text
default-titles: Default empty titles

2026-12-01
  09:14  Taken from the queue: “Default empty titles”
  09:14  Run started: plan with opencode small-model, build with opencode large-model
  09:16  Turn ended, plan: plan.checked (opencode small-model, 95s, 4100 output tokens).
  09:16  Asked the person: “Which text replaces an empty title?”
           Next: wl run default-titles --reply "<answer>"
  11:20  Answered: “Use Untitled.”
```

`wl factory report` still gives the totals of the queue. The [loop guide](../README.md) explains how `wl`
knows when you last looked.

## Hear from the factory without looking

`wl status` has every fact of this section. To get them where you are, bind `notify.person` to a command. Run
`wl config detect` to see the recipe for your desktop, and apply it if you want it, with
`wl config apply notify-macos --user` or `wl config apply notify-linux --user`. The
[extending guide](../extending/notifications.md#your-command) describes the variables and
shows a webhook.

`notify-about` chooses what you hear, separated by commas, or `none`:

| Kind | When | By default |
| --- | --- | --- |
| `parked` | A run needs an answer | Yes |
| `policy` | The policy ends in less than `notify-before`, 24 hours by default, or it ended | Yes |
| `paused` | The factory [takes nothing new](factory.md#when-the-problem-is-not-the-task), and why | Yes |
| `goal` | The factory works no more [for a goal](goals.md#let-the-factory-work-towards-a-goal), and why | Yes |
| `review` | A pull request waits for you, with the tasks that wait for its merge | No |
| `empty` | There are no tasks left to take | No |
| `summary` | What was done, what waits and what it cost, each `day` or `week` of `notify-summary` | No |

```sh
wl config set notify-about parked,policy,paused,goal,summary --user
wl config set notify-quiet 22:00-08:00 --user
```

- **Once for each cause.** You hear of it again only when it ended and came back, also after a restart.
- **Nothing is urgent.** In the hours of `notify-quiet`, in the time of the machine, nothing is sent. What waited comes
  after them in one message, without what was solved by then.
- **A policy that ends soon** is told with `wl policy extend --expires 7`, which gives it seven days more. Only you can
  run it. A policy that you granted for less than `notify-before` is told when it ends, and not before.
- **A failed message** is tried again at later passes, three times in all. One that was interrupted is not repeated,
  because it may have arrived. A message never stops the work.
- Messages are sent by `wl factory` and its watch. When neither runs, nothing is sent.

## See that each action had its effect

A command can end well and change nothing, and an answer can be lost on the way. So `wl` reads again what it changed,
and records what it saw. `wl factory report`, `wl policy report`, `wl log <slug>` and
[the proof of the change](proof.md#write-it) show it.

| After `wl` | It looks at |
| --- | --- |
| Opened a draft or marked it ready | The pull request: its state, whether it is a draft, and its commit |
| Merged or recorded a release | The pull request that it reads anyway: whether it is merged, and with which commit |
| Changed a flag | What the flag says |
| Moved a card | The card, with [`tasks.item`](../extending/tracker.md#read-one-task-again) |
| Made a task | The task: its title, whether it is open, and its card |
| Left a comment, or sent you a message | Nothing, because no command reads them |

There are four answers:

| It says | What it means | What `wl` does |
| --- | --- | --- |
| Seen | It is as it was asked | Goes on |
| Seen, and what it is instead | It is not as it was asked, also at a second look | Tells you once, and what depends on it waits |
| Not known yet | It could not be read, or the first look found something else, because some services take a moment | Looks again at its next pass, before it does anything more with it |
| Not seen | Nothing reads it, and the line says why | Goes on |

- **A lost answer is not a failure.** When `wl` ended or the connection fell before the answer, it looks first. What is
  already done is not done again.
- **Only what depends on it waits.** A release waits for its merge, the next step of a flag waits for the one before, and
  a card stays where it is. The rest of the queue goes on. Taking a flag back because of its numbers never waits.
- **It looks once for each action in a pass.** A merge and a release need no reading of their own.

After you correct it, `wl factory start` tells the factory to go on with cards, tasks, merges and flags. A pull request that is not
as it was asked stops its own run, and the message has the command that goes on with it.

<!-- navigation: npm run docs writes it -->

---

[← Answer a run](answer.md) · [All the pages](../README.md) · [Recover after a crash →](recover.md)
