<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Know what happened while you were away**

# Know what happened while you were away

You will know in a minute what the factory did, what waits for you and whether each action had its effect.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Look when you come back](#look-when-you-come-back)
- [Hear from it without looking](#hear-from-it-without-looking)
- [See that each action had its effect](#see-that-each-action-had-its-effect)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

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

On Linux, the recipe is `notify-linux`. [Any command of yours](../extending/notifications.md) can take the message somewhere else. `notify-about` says what you
hear:

| Kind | When | By default |
| --- | --- | --- |
| `parked` | A run needs an answer | Yes |
| `policy` | Your policy ends soon, or ended | Yes |
| `paused` | The factory takes nothing new, and why | Yes |
| `goal` | It works no more for a goal, and why | Yes |
| `review` | A pull request waits for you | No |
| `empty` | There are no tasks left | No |
| `summary` | What was done, what waits and what it cost, each `day` or `week` | No |

You hear once for each cause. In the quiet hours nothing is sent, and what is still true comes after them in one message.
Messages are sent by the factory, so when it does not run there are none.

## See that each action had its effect

A command can end well and change nothing. So after `wl` opens a pull request, merges, changes a flag, moves a card or makes
a task, it reads it again:

| The report says | What it means |
| --- | --- |
| Seen | It is as it was asked |
| Seen, and what it is instead | It is not. You are told once, and only what depends on it waits |
| Not known yet | It could not be read. The next pass looks again |
| Not seen | Nothing can read it, and the line says why |

After you correct it, `wl factory start` tells the factory to go on.

## What can go wrong

| Message | What to do |
| --- | --- |
| `Policy … expired.` | Give it more days with `wl policy extend --expires 7` |

If you hear nothing, run `wl factory service status`: the factory may not be running.

## Next

- [Answer a run](answer.md)
- [Recover after a crash](recover.md)

<!-- navigation: npm run docs writes it -->

---

[← Answer a run](answer.md) · [All the pages](../pages.md) · [Recover after a crash →](recover.md)
