<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Know what happened while you were away**

# Know what happened while you were away

> **In short.** You see in a minute what was done, what waits for you and whether each action had its effect. If you
> prefer not to look, `wl` can tell you.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Look when you come back](#look-when-you-come-back)
- [Hear from it without looking](#hear-from-it-without-looking)
- [See that each action had its effect](#see-that-each-action-had-its-effect)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

You come back in the morning or after a meeting, and [the factory](factory.md) or [a run](run-alone.md) was working. Or
you do not want to look every hour, and prefer that something tells you when it needs you.

Nothing to look. To hear about it without looking, a command that can send you a message.

## Look when you come back

| Command | It tells |
| --- | --- |
| `wl status` | What needs you, first of all |
| `wl log` | What changed since you last looked |
| `wl factory report` | Each task, how far it went, why it stopped and what it cost |
| `wl view` | The same in a page |

```text
$ wl factory report
…
- 31 Invoices show the month as a number: draft (40s, 11200 output tokens).
  …
  Review rounds: 1. The last one reached the minimum of 8.
    Scores of the last one: correctness 10, security 10, guidelines 10, tests 10
  …
  Pull request: https://github.com/example/dates/pull/1 (no checks)
  spec decided by policy policy-4c21d7. …
  result decided by policy policy-4c21d7. … No person read
  the change. …
  Seen afterwards: its pull request.
…
```

## Hear from it without looking

```sh
wl config apply notify-macos --user
wl config set notify-about parked,policy,paused,goal,summary --user
wl config set notify-quiet 22:00-08:00 --user
```

On Linux, the recipe is `notify-linux`. [Any command of yours](../extending/notifications.md) can take the message
somewhere else. `notify-about` says what you hear:

| Kind | When | By default |
| --- | --- | --- |
| `parked` | A run needs an answer | Yes |
| `policy` | Your policy ends soon, or ended | Yes |
| `paused` | The factory takes nothing new, and why | Yes |
| `goal` | It works no more for a goal, and why | Yes |
| `review` | A pull request waits for you | No |
| `empty` | There are no tasks left | No |
| `summary` | What was done, what waits and what it cost, each `day` or `week` | No |

You hear once for each cause. In the quiet hours nothing is sent, and what is still true comes after them in one
message. Messages are sent by the factory, so when it does not run there are none.

## See that each action had its effect

A command can end well and change nothing. So after `wl` opens a pull request, merges, changes a flag, moves a card or
makes a task, it reads it again:

| The report says | What it means |
| --- | --- |
| Seen | It is as it was asked |
| Seen, and what it is instead | It is not. You are told once, and only what depends on it waits |
| Not known yet | It could not be read. The next pass looks again |
| Not seen | Nothing can read it, and the line says why |

After you correct it, `wl factory start` tells the factory to go on.

## Situations that you will meet

**You get too many messages.** Leave only `parked` in `notify-about`. It is the one that stops something until you
answer.

**It says that it could not see an effect.** The action was asked, and `wl` has no way to read whether it happened. Look
at it yourself once. Better, [connect the command that reads it](../extending/project-tools.md).

**You want to read what was built, and not a list.** `wl view` has each change with its evidence, and each pull request
begins with what changes and why.

## Questions

**Does the message have our code?** It has the question or the reason, the next command and the link. A question can
quote a text of the project, so choose a place that may have it.

**Does a run in a terminal tell me too?** The messages are sent by the factory. A run in a terminal ends there, and
prints what it needs.

| When it says | Do this |
| --- | --- |
| `Policy … expired.` | Give it more days with `wl policy extend --expires 7` |

If you hear nothing, run `wl factory service status`: the factory may not be running.

**Related:** [Answer what it asks](answer.md) · [Have it tell you somewhere else](../extending/notifications.md) ·
[What you hear](../reference/settings/factory.md#what-you-hear)

<!-- navigation: npm run docs writes it -->

---

[← Answer what it asks](answer.md) · [All the pages](../pages.md) · [Recover after a crash →](recover.md)
