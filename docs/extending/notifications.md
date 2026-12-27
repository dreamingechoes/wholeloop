<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Extending](../pages.md#extending) › **Tell the person about a run**

# Tell the person about a run

Hear from a run that stopped in the place that you already look at.

## Your command

A [factory watch](../guides/factory.md#keep-it-watching) runs the `notify.person` command once for
each stop that needs the person, and for the other things that
[`notify-about`](../guides/away.md#hear-from-it-without-looking) names. The point accepts a `command` binding, or `none` to send nothing.
The command runs in the repository, has ten seconds to finish, and reads the message from its
environment:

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

For Slack, set `SLACK_WEBHOOK_URL` where the watch runs and apply
[slack-notice](../../recipes/slack-notice/recipe.json) with `--user`.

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

<!-- navigation: npm run docs writes it -->

---

[← Read errors and signals](errors-and-signals.md) · [All the pages](../pages.md) · [Add a source of research →](research-source.md)
