# Answer a run

Give a run that stopped what it asks for, and let it go on.

## Answer a parked run

A run that needs you is parked. It gives its place to the next item, and only your answer or your
own `wl run <slug>` resumes it. `wl status` shows each parked run first, with its question and how
long it has waited. Answer from your own terminal:

```sh
wl answer shorten-titles "Mark a shortened title with an ellipsis."
```

The command records the answer and returns. The watch resumes the run with it at its next pass, in
the client session that asked. A ready decision takes only `approve`, for the committed tree you
reviewed. If the run moved on after you were asked, the answer is refused and you are asked again
with the reason.

A stop that an answer cannot resolve, such as a limit, names its own next step. `wl run <slug>
--reply "<answer>"` still answers and waits for the turn.

To hear about it without looking, bind [`notify.person`](away.md#hear-from-the-factory-without-looking) to a command. Each
stop is sent once.

`wl factory report` lists the escalations with how long each waited and how it ended.

<!-- navigation: npm run docs writes it -->

---

[← Let routines propose maintenance](maintenance.md) · [All the pages](../README.md) · [Know what happened while you were away →](away.md)
