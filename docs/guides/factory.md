# Keep the factory running

Have the work taken, built and corrected all the time, also after a restart.

<!-- contents: npm run docs writes them -->
- [Stop and report](#stop-and-report)
- [Keep the factory watching](#keep-the-factory-watching)
- [Start the watch again by itself](#start-the-watch-again-by-itself)
- [When the problem is not the task](#when-the-problem-is-not-the-task)
- [Get a draft to green](#get-a-draft-to-green)
- [Integrate reviewed work](#integrate-reviewed-work)
<!-- end of the contents -->

## Stop and report

Use `wl factory stop` to stop taking items while active work finishes. Its cards and comments wait until the factory starts again.
`wl factory report [--since <date>] [--json]` shows the recorded endpoint and
pull request, decisions with their evidence, stops and cost. `wl status`
shows the current factory state. A changed queue binding needs a fresh grant.

## Keep the factory watching

`wl factory` makes one pass over the queue and ends. `wl factory --watch` repeats the pass, every
5 minutes or at the `--interval <minutes>` you choose. Each pass reads the queue, takes new items
within the limits and resumes the runs you have answered.

```sh
wl factory --watch --parallel 2
```

The watch ends when the policy expires or is revoked, when you run `wl factory stop`, or when the
queue binding changes. An interrupt such as Ctrl-C asks for the same end as `wl factory stop`:
active runs finish first. A new grant with the same queue replaces the limits without a restart.
When the queue cannot be read, the pass records why and the next one tries again.

A repository has one watch at a time, and a second is refused with the time the first one started.
If the process of a watch is gone, `wl status` reports it as stale and `wl factory --watch`
replaces it, together with the runs it left in the middle of a step.

A spent daily allowance does not end the watch. It waits for the next UTC day, when the
allowance is counted from zero, and `wl status` says when that is. The limits for each run stay
the same.

A run can be half done when the day ends, or when it used the part of the day that it was given
while others worked. It stops there and says from when it goes on. The watch takes it up again by
itself, before anything new, and tells nobody.

Without a watch, `wl run <slug>` goes on with it from that moment. A run that reached its own limit
is different: only you can raise it, so it waits for you.

## Start the watch again by itself

A terminal closes, and a machine restarts. The factory service is the same watch, started by your system instead of by
you. See what it would write, then install it:

```sh
wl factory service install
wl factory service install --apply
```

It is a launch agent on macOS and a user unit of systemd on Linux, for your user only, so no administrator is needed.
Each repository has its own. It starts when you sign in, and again when it fails.

| Command | What it does |
| --- | --- |
| `wl factory service status` | Says whether it is installed and working, what it waits for, and the last lines of its log |
| `wl factory stop` | Stops taking work. It stays stopped, also after a restart |
| `wl factory start` | Goes on after a stop, or after it gave up |
| `wl factory service remove --apply` | Ends it and removes its file |

It runs `wl factory --watch --stay`. Where a watch would end, `--stay` waits and says for what:

- **Without a policy**, or with one that expired, it takes no work. It goes on when you grant another one. Installing
  the service gives no permission.
- **After an error** it starts again, after 1 minute, then 2, then 4, up to an hour. An hour of work without an error
  starts the count again. After `factory-restarts` in a row, 5 by default, it gives up and runs `notify.person`.
- **After a restart of the machine** it recovers the runs that were left in the middle of a step.

`factory-interval` and `factory-parallel` are settings, so the service, your terminal and the rest of your team can
share them. The options of a command win.

```sh
wl config set factory-parallel 2
```

**It starts through your own shell**, as a terminal does, so your clients are on the PATH and signed in. No value of
your environment is written in its file. The install starts `wl` in the same way first, and says which client would not
work there. `wl factory service check` repeats that look.

**What it cannot do.** It does not run while a laptop sleeps. On Linux it needs one command to run without a session,
which `wl` shows and does not run. macOS can ask whether it may use an external disk or a folder such as Documents, and
until you allow it the service cannot work there. The install waits for an answer of the service and says when there is
none.

If you move the repository, remove the service before and install it again after.

### With another tool

Anything that keeps a process alive can do the same. A container that has the repository, its store and the clients:

```yaml
services:
  factory:
    image: your-image-with-wl-and-its-clients
    command: wl factory --watch --stay
    working_dir: /work/project
    restart: on-failure
```

A scheduler can make one pass each time, which ends by itself:

```text
*/30 * * * * cd "$HOME/code/project" && wl factory
```

## When the problem is not the task

A run that cannot go on is parked, and the factory takes the next task. When the base does not pass its checks or a
sign-in expired, the next one would end in the same way. The factory then takes nothing new, and comes back by itself:

| What happens | What the factory does | It goes on |
| --- | --- | --- |
| The checks fail on the base | Takes nothing new, before any turn of a model | When the base changes, and it looks again after an hour |
| A client has no sign-in that works | Uses `factory-fallback`, or takes nothing new | When the client says that it is signed in, or works again |
| A client reached the limit of its account | The same | At the time that the client gives, or after longer and longer pauses |
| The queue, the code host or the service of a client does not answer | Tries again after 1, 2, 4 minutes and so on, up to an hour | When it answers |
| Several tasks in a row stop for the same cause | Takes nothing new, and asks you | When you answer one of them, or with `wl factory start` |
| The pipeline of the default branch fails after [a merge of the policy](merge-alone.md#let-a-policy-merge) | Takes nothing new, merges nothing, and prepares the way back | When that branch passes, or with `wl factory start` |
| One task fails again and the others do not | Parks that task, and goes on | At once |

`wl status`, `wl factory report` and the log of the service give the cause and since when, and your
[`notify.person`](away.md#hear-from-the-factory-without-looking) command hears it once, with the kind `paused`:

```text
Nothing new since 2026-12-01T02:10:00.000Z: npm test fails on main. It goes on when main changes, and looks again at 2026-12-01T03:10:00.000Z.
```

- Only the intake stops. Answers, follow-ups and what is already open go on when they can.
- A task that met the problem is not parked. It waits and goes on by itself, with the attempts that it had, and it goes
  first: it is how the factory finds out that the problem ended.
- The base is checked in a worktree of its own, once for each commit. A build that starts from it does not repeat the
  checks.
- `factory-pause-after` is how many tasks in a row are enough, 3 by default. A question or a decision never counts,
  because it belongs to its task. `off` parks each task as before.
- `factory-fallback codex,opencode:provider/model` names the clients that a new task can use while yours cannot
  work. It uses the first one that can, for all its steps. A task that already started waits for its own.

`wl` never repairs the base by itself, and a build does not start on a base that fails. Correct it yourself, or revert
what broke it. Only what a policy merged comes with a draft that takes it back.

## Get a draft to green

A draft is not the end of an item. At each pass, `wl factory` and `wl factory --watch` read the open
pull requests that the factory opened, before they take anything new:

| What the code host says | What the pass does |
| --- | --- |
| Some check is still running | Nothing. The next pass reads it again |
| All green, and nothing was asked | Nothing. A comment can still come later. With [`--review angles`](merge-alone.md#go-to-ready-with-nobody-there) and the ready point, it marks the pull request ready. With `--until merged`, it [merges it](merge-alone.md#let-a-policy-merge) |
| A check failed, or a change was asked for in a line of a file | One follow-up on the same branch, which updates the pull request |
| A check was cancelled, or failed without any output | Leaves it to you |
| A check that failed also fails on the base commit | Leaves it to you, because the change did not break it |
| The same check fails with the same output after a follow-up | Leaves it to you |
| A comment asks something, or names no line of a file | Leaves it to you |
| It is merged or closed | Nothing. `wl release <slug>` records it |
| It cannot be read | Says so in the report. The next pass tries again |

`wl` never waits for a check inside a pass, and it never runs a failed check again. Between two
passes nothing is asked of the host, so `wl status`, `wl log` and the report repeat what the last pass
read, with the number of the follow-up.

A follow-up is an attempt of the same build. It counts for `--attempts`, spends from the allowances of
the run and of the day, and needs the result point in the policy:

```sh
wl policy grant --points spec,result --until draft --attempts 3
```

**Which checks count.** The ones that the repository requires. When it requires none, as in many
private repositories, all of them count. This is the same for `wl run`.

**Whose words count.** With nobody there, only a comment of an account that can write to the
repository starts a follow-up. The host says which ones can: write or admin permission on GitHub, the
Developer role or a higher one on GitLab. Any other comment, also one of an app, waits for you, and you
are told once. `wl run <slug>` from your terminal answers every comment, because you decided to run it,
and it says which accounts cannot write.

The text of a comment or of a log reaches the model quoted, as evidence of what is wrong. It cannot
change the approved spec, the paths that the policy allows or the policy.

## Integrate reviewed work

With `--until integrated --integration <branch>`, work that you reviewed, or that passed [a review
by angles that you granted](merge-alone.md#go-to-ready-with-nobody-there), advances the named branch
in order. The factory uses fast-forwards so the resulting tree is the one that passed checks and
review.

If the branch diverges or a change needs an update, the factory leaves it for the person to
reconcile and recheck. A dependent slice can use an earlier slice on that branch. One draft pull
request carries the integrated items to the person for review.

Tracker comments need both `--comment` in the grant and a separate
`tasks.comment` command binding. The GitHub recipes supply both bindings.
The comment command reads `WHOLELOOP_TASK_ID`, `WHOLELOOP_TASK_URL` and
`WHOLELOOP_TASK_COMMENT` from its environment. The factory reserves one
attempt for each item before sending, so an uncertain response cannot produce
a second comment, and the report says that nobody knows if it arrived. A command
that [looks for the comment before it writes](../extending/tracker.md#send-a-comment-only-once)
can be sent once more.

<!-- navigation: npm run docs writes it -->

---

[← Release with nobody there](release-alone.md) · [All the pages](../README.md) · [Turn what goes wrong into tasks →](signals.md)
