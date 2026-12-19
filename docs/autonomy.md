# Autonomy

A [policy](philosophy.md#policy) is a personal grant of particular [decision points](philosophy.md#decision-point)
within defined limits, up to an [endpoint](philosophy.md#endpoint). It is scoped to one repository
and expires. The [loop](loop.md) remains available under the repository's supervised approval settings.
See the [command reference](commands.md) for the exact usage of `wl policy`, `wl run` and `wl factory`.

## Autonomy

Grant a repository policy from your terminal or after answering in the current client session.
It belongs to your per-user store and expires after seven days by default, with a maximum of
thirty. `wl policy show` shows its rules, limits and usage. `wl policy extend --expires 7` renews
it with your consent, and `wl policy revoke` ends it at the next decision.

```sh
wl policy grant --preset overnight --until draft --points spec,result --kinds fix --paths src,test
wl policy show
wl policy report --since 2026-01-01
```

The named points are `spec`, `result`, `ready` and `integrate`. The available endpoints are
`planned`, `built`, `draft`, `ready` and `integrated`. The last needs `--integration <branch>`
and the branch must differ from the default. Choose each point explicitly. The `overnight`
and `week` presets fill the limits. Without a preset, recorded costs can supply twice the
median tokens and time for a change of the allowed kind. Supply `--tokens <run,day>` and
`--hours <run,day>` to choose both, and `--runs` for the daily intake. `--attempts` limits the
build's checks and `--max-diff` counts added and deleted lines. Paths are repository-relative
files or directory prefixes, with `.` for the repository. Use `--forbid` to exclude paths.
A repository can require the person's approval or add `Policy forbidden paths` in its guide
with a backticked list of paths. `wl rules` and `wl doctor` show those restrictions.

`wl plan approve --by policy` requires a checked spec that preserves the written criteria of
its authorized tracker item. A PRD, frame, release, rollout, learn decision and manual evidence
stay with the person. For a build, `wl policy review <slug>` records the person's review on the
checked tree. Use `--finding "<open finding>"` to keep a finding open. `wl build commit --by policy`
and `wl pr --ready --by policy` require passing checks and a clear review of that exact tree.
Status, the pull request and `wl policy report` identify the policy and its evidence. To replace
its recorded decision, use `wl policy override <slug> <point> --note "<why>"`.

Only your explicit `--comment` grant can allow one tracker comment per item at its stop.

### Run while away

Use `wl run <slug>` to continue a change, or `wl run --idea "<text>" --type fix` to
start one. Set `run-client` and `run-model` with `wl config set`, or select them for
one run with `--client` and `--model`. Use `wl config set run-client <id> --user` and `wl config set run-model <model> --user` for personal defaults. Headless plans and builds use their own worktree. The turn reads its spec and tracker item at relative paths in that checkout, with the main work folder synchronized by `wl`. A
planned endpoint requires an approved spec and a built endpoint requires a checked
commit. With an initiative, the run selects a slice whose prerequisites are recorded.

Each [headless turn](philosophy.md#headless-turn) works on one step. The run reads its records to choose the next step.
It stops at the endpoint, on a refusal or a question, when a limit is reached, or
when the client fails or times out. The report lists each step, the recorded
decisions with their evidence, wall time, first-reply input tokens when recorded, and output tokens. `wl doctor <client>` shows the sample plan prompt and skill sizes and flags obsolete `wl-` skills. Headless skill permissions list the shipped names. A refused compound `wl` command gets one fresh turn with a correction to use plain commands; another refusal stops the run. `wl status`
shows the active or stopped [run](philosophy.md#run). An unavailable token cost stops further work.

The grant and show reports name repository approval rules that narrow a grant, and the practical endpoint. Repository settings take precedence over personal settings. A ready endpoint requires a clear recorded review. If a checked draft has an open `wl policy review <slug> --finding "<finding>"`, resume with `wl run <slug>` to rework the same branch within the remaining policy attempts.
`wl pr <slug> --status` reads required CI and review comments from the published head. A run
can rework a failed required check or placed review finding from the person’s terminal or
under a policy covering the result point. The same attempt limit covers the original build and
all follow-ups. Questions and comments without a safe file location stop for the person.

Answer a stopped plan or build from your own terminal with `wl run <slug> --reply "<answer>"`.
The reply resumes the native session and is checked against the spec or checked
result it was asked about. Use `wl run <slug>` again after resolving a stop that
does not need a reply. For a ready decision, review the named committed tree and reply `approve` from your terminal, or record the finding with `wl policy review`.

### Take work from a tracker

Bind `tasks.queue` to a command that prints a JSON list or one JSON object per
line. Items carry `id`, `title`, `body` and an HTTP link in `url`. Apply
`wl config apply github-issues` to use open issues labelled `wl-autonomous`.
Give each item written acceptance criteria. The run slug comes from the title and the branch uses the repository’s naming pattern with the item number when available. A verified issue in the same repository adds `Closes #<number>` to the commit and pull request. Other tracker items are linked by URL. Use a `Type: fix` line when the
policy covers several kinds. An initiative item can name its existing plan with
`Initiative: <slug>` and `Slice: <slug>`.

Grant the policy after choosing the queue. For example, use
`wl policy grant --until draft --points spec --runs 3`. Run `wl factory` to
take untaken items in their own worktrees. Use `--parallel <n>` to set the
maximum concurrent runs up to the daily allowance. Work that needs an answer
stays available for the person, and intake moves on to the next item.
Dropping a run or closing its pull request without a merge lets the factory take
the labelled item again, with a new slug linked to the earlier run. Its old branch
and worktree remain for the person. A merged item needs a new tracker item.
If a token or time limit stops a run, the report breaks down recorded turns by
step, including refusals. Review the limit with `wl policy grant` or open an
already committed build with `wl pr <slug>` from your own terminal.

Use `wl factory stop` to stop taking items while active work finishes.
`wl factory report [--since <date>] [--json]` shows the recorded endpoint and
pull request, decisions with their evidence, stops and cost. `wl status`
shows the current factory state. A changed queue binding needs a fresh grant.

With `--until integrated --integration <branch>`, reviewed ready work advances
the named branch in order. The factory uses fast-forwards so the resulting tree
is the one that passed checks and review. If the branch diverges or a change
needs an update, the factory leaves it for the person to reconcile and recheck.
A dependent slice can use an earlier slice on that branch. One draft pull
request carries the integrated items to the person for review.

Tracker comments need both `--comment` in the grant and a separate
`tasks.comment` command binding. The GitHub recipe supplies both bindings.
The comment command reads `WHOLELOOP_TASK_ID`, `WHOLELOOP_TASK_URL` and
`WHOLELOOP_TASK_COMMENT` from its environment. The factory reserves one
attempt for each item before sending, so an uncertain response cannot produce
a second comment.
