# Know what a step costs

See what each step took, and what the next one usually takes.

## What a run cost

`wl cost <slug>` shows what each step of a run cost: plan, each approved revision, build, each
follow-up, release, rollout, learn and drop, with the time, the person's messages, the tool calls
and the tokens, read from the client's own session files.

Each event `wl` records names the client session it ran in; for runs recorded before that, the
session is found by repository and time, and the report says so. A step whose session cannot be read
shows its time from the record and the rest as unknown, with the reason.

A rollout and its checkpoints can alternate for days, and each has one row that adds up its parts.
Only the turns that recorded something for them count, or that started with `/wl-rollout` or
`/wl-learn`, because the same session does other work meanwhile. A reading of a metric counts in the
step that asked for it.

The `Steps` row adds up the steps. When subagents contribute, a line shows their thread count and
share of the totals, and JSON includes the breakdown per step and in the total.

Another line counts the turns that fall between steps in no row, such as cleaning up branches after
a release, or other work in the days of a rollout. Shared turns split at recorded events, and
intervening turns that belong to another run stay with that run.

Time is the client's working time without pauses between turns, and a shared turn is marked. JSON
adds `activeSeconds` alongside the original times. Dropped runs report their cost and the reason.
`wl cost` without a slug totals the runs in the current repository, including drops. Money is left
out: prices change and depend on the plan.

## What a step usually costs

Before a step starts, `wl` says what steps like it have cost, from its own records:

```text
Usually: 2 to 6 minutes and 4k to 11k output tokens (14 builds of normal difficulty with opencode example/large)
```

It appears in `wl discover start`, in `wl plan approve` for the build that follows, and in `wl run`
before its plan and its build. `wl policy grant` says how many items a day the grant is enough for.

- **What is compared.** The same step with the same client and model, and for a build the same
  [difficulty](models.md#choose-the-model-by-how-difficult-the-task-is), in this repository. With
  fewer than five, `wl` looks at all your repositories and says so. With fewer than five there too, it
  gives no range.
- **What the range is.** It holds most of the latest fifty steps. A single step that took much longer
  than the rest does not move it.
- **What counts.** A step that ended, with one model and with all its tokens and its time known. The
  turns of `wl run` are always measured. A step of your own session is measured when it ends, if `wl`
  can read the records of the client, so the steps from before this existed are not compared.
- **How good it was.** `wl cost <slug>` shows the forecast that was made next to what the step cost.

It is not a limit and asks no model. When the upper end is above what is left of the run or the day,
`wl run` says it with the option to look at, and starts anyway.

<!-- navigation: npm run docs writes it -->

---

[← Follow a launch](launch.md) · [All the pages](../README.md) · [Learn from what repeats →](lessons.md)
