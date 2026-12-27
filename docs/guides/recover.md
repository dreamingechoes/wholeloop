# Recover after a crash

Go on where the work was, after a restart or a program that ended.

## After a crash

When the machine restarts or the terminal closes in the middle of a step, `wl status` and the
factory report show the run as interrupted, with its step and the time. The next watch recovers
such runs before it takes new items. `wl run <slug>` recovers one run without a watch. Nothing
starts the watch again by itself.

Recovery takes the run back to its last recorded state:

1. It stops the client process that was left behind, only when that is certainly the same process.
2. It puts the checkout's work files back. A spec draft of the client is kept, and when you changed
   the spec since then, your version stays and the draft is saved as `spec.interrupted.md`.
3. It records a commit or a pull request that already exists, when it matches the checked tree.
4. It continues from the recorded step in a new client session. An answer you had given is used
   again if its step has not changed, in the session that asked, because it only counts there.

The interrupted turn counts towards the run and the day. It is read from the client's own record.
Without a readable record, everything the turn was allowed to use counts as spent.

The run is parked, and you are told as for any other stop, when recovery cannot be sure: a client
that may still be running, changes outside the policy's paths, or a commit that does not match the
checked tree. The same happens when a step is interrupted a second time without progress. Recovery
deletes nothing and never repeats a commit, a pull request, a comment or a notification.

A lock left by an earlier version does not say who holds it, so it is never taken over. The refusal
names the file to remove once you have checked that no `wl run` or `wl factory` is working there.

<!-- navigation: npm run docs writes it -->

---

[← Know what happened while you were away](away.md) · [All the pages](../README.md) · [Choose models →](models.md)
