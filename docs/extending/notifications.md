<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Have it tell you somewhere else**

# Have it tell you somewhere else

> **In short.** When something needs you, `wl` runs a command of yours with the message. That command decides where it
> goes: your desktop, a channel or your phone.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Your command](#your-command)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

[The factory](../guides/factory.md) works while you do something else, and you do not want to look every hour. For your
desktop and for Slack there is a recipe already, below.

## Your command

A [factory watch](../guides/factory.md#keep-it-watching) runs the `notify.person` command once for each stop that needs
you, and for the other things that [`notify-about`](../guides/away.md#hear-from-it-without-looking) names. The point
accepts a `command` binding, or `none` to send nothing. The command runs in the repository, has ten seconds to finish,
and reads the message from its environment:

| Variable | Value |
| --- | --- |
| `WHOLELOOP_NOTIFY_SLUG` | The run that is waiting, or `factory` when it is not about one |
| `WHOLELOOP_NOTIFY_KIND` | `question`, `decision`, `refusal` or `limit` for a parked run. `policy`, `paused`, `review`, `empty` or `summary` for the factory. `several` when it joins what waited for the end of the quiet hours |
| `WHOLELOOP_NOTIFY_TEXT` | The question, or why the run stopped. It starts with the routine when one proposed the work |
| `WHOLELOOP_NOTIFY_NEXT` | The command or step that continues it |
| `WHOLELOOP_NOTIFY_URL` | The pull request or tracker item, when there is one |

An exit status of 0 records the notification as sent. Any other status records a failure, which
is tried again at later passes, three times in all. The text can quote the client, so quote each
variable and never evaluate it. Values of environment variables named like credentials or webhooks are
replaced with `<hidden>` before the message is recorded or sent.

`wl config detect` proposes [notify-macos](../../recipes/notify-macos/recipe.json) when `osascript` is
on PATH and [notify-linux](../../recipes/notify-linux/recipe.json) when `notify-send` is. Apply one with
`--user`, since the desktop is yours and not the repository's.

For Slack, set `SLACK_WEBHOOK_URL` where the watch runs and apply [slack-notice](../../recipes/slack-notice/recipe.json)
with `--user`.

To send the message to another webhook, save this script as `notify-webhook.sh` in a directory
of your own. It needs `jq` and `curl`, and reads the address from the environment of the watch:

```sh
#!/bin/sh
set -eu
: "${NOTIFY_WEBHOOK_URL:?Set the webhook address.}"
# jq builds the JSON, so no character of the question can change its structure.
jq -n '{text: "\(env.WHOLELOOP_NOTIFY_SLUG) (\(env.WHOLELOOP_NOTIFY_KIND)): \(env.WHOLELOOP_NOTIFY_TEXT)\n\(env.WHOLELOOP_NOTIFY_NEXT)"}' |
  curl -fsS -m 8 -H 'Content-Type: application/json' --data-binary @- "$NOTIFY_WEBHOOK_URL"
```

Bind it for yourself, with the path where you saved it:

```sh
wl config bind notify.person command 'sh "$HOME/.config/wholeloop/notify-webhook.sh"' --user
```

The question then leaves your machine, so choose a destination that may receive it.

## Situations that you will meet

**You want to try it.** Run your script by hand, with the variables of the table written before it.

**Nothing arrives.** Look at `wl factory report`: it says when a message failed. Usually the variable with the address
is not where the factory runs.

## Questions

**Can I answer from the message?** No. It brings the command, and you run it where you can
[decide](../reference/decisions.md#where-you-can-decide).

**Is it safe to send it to a channel?** The message has the question and the name of the work, and it leaves your
computer. Choose a place that may have it.

**Related:** [Know what happened while you were away](../guides/away.md) ·
[What you hear](../reference/settings/factory.md#what-you-hear)

<!-- navigation: npm run docs writes it -->

---

[← Read errors and signals](errors-and-signals.md) · [All the pages](../pages.md) · [Add a source of research →](research-source.md)
