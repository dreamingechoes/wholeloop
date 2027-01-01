<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **How a result is measured**

# How a result is measured

Where a number comes from, what it is compared with and when it is read.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Where a number comes from](#where-a-number-comes-from)
- [Targets](#targets)
- [The baseline](#the-baseline)
- [The dates](#the-dates)
- [A rehearsal on the preview](#a-rehearsal-on-the-preview)
- [What only a person can say](#what-only-a-person-can-say)
<!-- end of the contents -->

## Where a number comes from

A metric is a name with a place to read it. You bind it once:

```sh
wl config bind metric.signup-rate command "node scripts/signup-rate.mjs"
wl config bind metric.signups tool "analytics.read_count" --args '{"scope":"production"}' --value '$.count'
wl config bind metric.support-requests person "the weekly support report"
```

| Channel | What `wl` does | The record says |
| --- | --- | --- |
| `command` | Runs it, and reads the number in its last line. `--value` takes it from somewhere else, as `$.results[0].count` in JSON or `re:Signups: (\d+)` in a text | observed |
| `tool` | Prints the exact call for your client, and reads its result in the records of the session | observed · client tool |
| `person` | Asks you, and takes `--metric <name> --value "<number>"` | declared by the person |

`0` is a number. A command that ends well and prints none is **no data**, and one that fails is **failed**. For one that
fails, `wl` prints what the command said and names each variable that it reads and that has no value. When a client
keeps no readable records, `wl` asks you for the value. In OpenCode, a server that gives values needs [`codemode:
false`](../../adapters/opencode/README.md).

A command can read `WHOLELOOP_CHECKPOINT_FROM`, `WHOLELOOP_CHECKPOINT_TO`, `WHOLELOOP_METRIC_WINDOW` and
`WHOLELOOP_METRIC_CLOSING_RULE`. A tool has `{window-start}`, `{window-end}`, `{window}` and `{closing-rule}` in its
arguments.

## Targets

| Target | It is met when |
| --- | --- |
| `at most 5`, `at least 40%` | The number is there, whatever it was before |
| `up 20%`, `down 10%` | It moved that much from its baseline |
| `at most baseline +5%`, `at most +5% over baseline`, `at least +20% relative` | The same, written in another way |

Words such as `at full exposure` or `at D+30` say when it applies and do not change the comparison. Give a number with the
unit of its baseline. `wl plan check` names the targets that it cannot read.

## The baseline

`wl pr` reads each number before the merge. `wl learn <slug> --baseline` repeats it while the change is not merged.

A plan can also have it written, as in `2% (declared 2026-12-01 · dashboard)`. For a change that is out already, `wl learn
<slug> --baseline` reads the days before it when the source can be asked for a period. Without any, the table says
`no baseline`, and you can still decide.

The first reading fixes the source, the window and the closing rule. If you change one on purpose, use `--redefine <name>
--note "<why>"`: the earlier baseline no longer counts.

## The dates

`Checkpoints: D+7, D+30` in the plan, or the `checkpoints` setting, say when to look. They count from the step that reached
everybody, or from the merge without a rollout. Each window goes from the date before to this one.

`wl next` and `wl status` say which date is next. When one arrives, `wl learn` shows the table with the baseline, the value,
the change, the target and who said it. A guardrail that is broken goes first. When a number changes after you answered,
`wl` asks you again.

Without dates, `wl learn` waits up to ten minutes for the deployment and runs the checks once.

## A rehearsal on the preview

With the `site` setting, `wl` can run the Success checks before the merge on the preview that your host makes of the pull
request. It changes the address of production for the one of the preview in each command:

```sh
wl config set site https://example.com
wl learn clear-dates --rehearse
```

A check that does not name the address cannot be rehearsed, and `wl plan approve` lists it. When the preview asks for a
sign-in, name the header that opens it and the variable with its secret. The value is never written anywhere:

```sh
wl config set preview-header "x-preview-bypass:PREVIEW_SECRET"
```

A rehearsal that could not run is written on the pull request with its reason, so that somebody looks by hand.

## What only a person can say

`wl confirm <slug> "<criterion>" --note "<what you saw>"` records what you looked at, and `--not-met` that it is not so. A
condition to roll back that did not happen uses `--not`. A decision about a change needs those answers, or a note that says
`Not checked: <reason>`.

<!-- navigation: npm run docs writes it -->

---

[← What we have measured](measurements.md) · [All the pages](../pages.md) · [What a turn may do →](turns.md)
