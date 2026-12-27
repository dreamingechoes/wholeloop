# Learn from a change

See whether a released change did what it was for, and decide what happens with it.

<!-- contents: npm run docs writes them -->
- [Decide what happens with it](#decide-what-happens-with-it)
- [Measuring an outcome](#measuring-an-outcome)
- [Learning at checkpoints](#learning-at-checkpoints)
- [Recording the person's checks](#recording-the-persons-checks)
- [Measuring a change that was not built with wl](#measuring-a-change-that-was-not-built-with-wl)
<!-- end of the contents -->

## Decide what happens with it

Once the change has had time to show its effect, `/wl-learn <slug>` checks what the spec's `##
Success` section names and records the person's decision: keep, iterate or remove. If deployment is
still running, `wl learn` checks again every 15 seconds for up to 10 minutes before running the
Success checks.

Within ten minutes of the merge, a deployment not yet recorded is read once more within 20 seconds.
`--no-wait` runs them immediately. A failed deployment is shown alongside the results. It also shows
criteria the reviewer confirmed when `wl release` recorded the merge.

A plan that follows an iterate or remove starts with `wl plan start <slug> --after <earlier-slug>`:
it prints the earlier decision and its note, `wl status` shows the link, and the release notes open
with the change it iterates on or removes.

For a slice, `wl learn` gives its place in the initiative and the number of slices merged.

## Measuring an outcome

Bind the metric named by an approved Measurement plan or Success check. A command binding
prints a number, with an optional unit, on its last output line. A person binding names where
they read the value. `wl config show --all` lists both.

```sh
wl config bind metric.signup-rate command "node scripts/signup-rate.mjs"
wl config bind metric.support-requests person "the weekly support report"
```

A Success line can end with `— checked by metric "signup-rate" up 20%`. Use `at most <n>`,
`at least <n>`, `down <n>%` or `up <n>%`. The latter two compare with the baseline. Approval
checks the binding and the target. An exit of zero with no number is **no data**. An unsuccessful
exit is **failed**, with its output shown. An observed zero remains a number.

`wl pr` reads the before-change metrics. Repeat the reading with `wl learn <slug> --baseline`
while the change is still unmerged. To supply a value when the channel is the person, run
`wl learn <slug> --baseline --metric support-requests --value "0"`. Omit `--baseline` to record a
current value after release. Baselines planned as `none by construction` or `not instrumented`
keep that provenance. On a rehearsal, a command that names the site reads the preview instead.

The first reading pins the channel, its source and value selector, the window and closing rule. To replace the
definition after an intentional edit, use `wl learn <slug> --redefine <name> --note "<why>"`.
Add `--baseline` before merge to read a new baseline. A changed source, selector, window or closing rule
makes the previous baseline unavailable for comparison. `wl learn` and `wl status --json` show
the latest reading, baseline, target and evidence label.

### Reading a metric through a client tool

```sh
wl config bind metric.signups tool "analytics.read_count" --args '{"scope":"production"}' --value '$.count'
```

The same `--value` option applies to command readers and to `flag.<name>`. Without a selector,
a command reads its last result line. Use a path such as `$.results[0].count` for JSON,
or a pattern such as `re:Signups: (\d+)` for a text result. The first capture, or the whole
match when there is no capture, supplies the number and optional unit. Tool arguments describe
the read. Authentication stays with the client and the MCP server.

When a tool reading is due, `wl` prints its exact name and arguments. Make that call in the current
client session, then retry the command. `wl` reads the call and result from that session, checks the
arguments, and records the number as **observed · client tool** with its session and call ID.

The log keeps only the selected value and a short excerpt. For a preview, a tool binding names the
production origin in its arguments so `wl` can substitute the preview origin.

`wl doctor <client>` reports which records the client keeps. When native results are unavailable,
`wl` asks the person for a value and labels it **declared by the person**. In OpenCode, use
`codemode: false` on a server that supplies observed values. This makes its calls direct and
the client records each tool's own result.

## Learning at checkpoints

Put `Checkpoints: D+7, D+30` in the approved Measurement plan, above or below the table.
Set a repository default with `wl config set checkpoints "D+7, D+30"`. An explicit
`Checkpoints: none` uses the ordinary learn flow. Dates start at the verified step that
reached full exposure, or the merge without a rollout. Each window ends at its checkpoint
and starts at the preceding checkpoint or at release for the first one.

`wl next` and `wl status` show the next due date. `wl learn <slug>` reads the due window
through the pinned bindings. A metric command can use `WHOLELOOP_CHECKPOINT_FROM`,
`WHOLELOOP_CHECKPOINT_TO`, `WHOLELOOP_METRIC_WINDOW` and `WHOLELOOP_METRIC_CLOSING_RULE`.
Tool arguments can use `{window-start}`, `{window-end}`, `{window}` and `{closing-rule}`
in JSON strings. The impact table carries the baseline, value, change, target and evidence.
An observed zero stays a number. Missing observations show their state, and failed
guardrails appear first.

Reading the same table again keeps an answer the person has already given. A changed value or
result calls for a fresh decision. Status records a fingerprint of the evidence used.

After seeing the impact, the person can choose `continue` to wait for the next checkpoint, or
`keep`, `iterate` or `remove`. A keep after a flagged release prepares `remove-flag.md` beside the
approved plan. A `tasks.track` command receives the proposal path in `WHOLELOOP_TASK_FILE` and a
stable `WHOLELOOP_TASK_KEY` to use when creating or finding the task.

A tool binding can put `{task-key}`, `{task-file}` and `{task-body}` in its JSON arguments and
select the task identifier with `--value`. Make the call `wl learn` requests, then repeat it to
verify the recorded result. Use the same key across retries. A repository skill binding can guide
the person through taking the proposal to their tracker.

`wl plan start --after <slug>` carries the decision, its reason and the latest impact table
into the next planning turn. With chaining on, iterate and remove lead to that plan in the
same turn, up to its approval. The release notes and `wl status --json` carry the recorded
checkpoint history.

## Recording the person's checks

After the person describes what they checked, run
`wl confirm <slug> "<criterion>" --note "<what the person saw>"`. For a negative
result, add `--not-met`. For a rollback condition that did not happen, use
`wl confirm <slug> "<rule>" --not --note "<what the person saw>"`. A rollback condition
that happened is handled by the rollback decision. Use the approved criterion text or the label printed by
rollout. Release, learn and status keep the note under **checked by the person**.

Rollout evaluates metric and person parts separately. Parts joined by `and` must all pass, and an
`or` can satisfy the criterion through either group. Read the printed command for an outstanding
confirmation or metric. A Measurement source such as `person: dashboard` works without a binding.

A baseline can read `2% (declared 2026-12-01 · dashboard)` or `declared 2026-12-01 · dashboard: 2%`.
Rollout names unreadable baselines using the same message as plan check. The measurement and rollout
tables can have prose above and below them.

When no earlier reading exists, a measured or declared baseline in the plan supplies the number,
unit and its original provenance. In a compound cell, put the comparison value after `=`. Plan check
shows which value will be used.

Relative targets include `at most baseline +5%`, `at most +5% over baseline`, `at most baseline
(+0%)` and `at least +20% relative`. A target can also say when it applies, as in `at least +20%
relative at full exposure` or `at least 30% at D+30`.

`wl` leaves those words out of the comparison, because the rollout and the checkpoints decide when a
metric is read. Plan check names the targets that it cannot read, and a reading that cannot be
compared says why. Give a value with the unit of its baseline.

Unconfirmed person Success checks are listed by `wl learn` with their confirmation commands.
A learn decision needs those confirmations, or the person's decision note giving the reason
as `Not checked: <reason>`.

## Measuring a change that was not built with wl

Most of what you have in production was there before `wl`. Name the merged change and say what it was
for:

```text
$ wl learn start faster-search --change 128 "People find an order at the first attempt"
Change: pull request 128, merged 2026-11-20 as 4f2a91c.
Not built with wl: no criteria, checks or approval were recorded.
Outcome: .wholeloop/work/faster-search/outcome.md
Next: write its Success checks with the person, then run wl learn faster-search
```

`--change` takes a pull request, its address, or a commit of the default branch. `wl` reads the merge
itself and refuses a change that has not merged. For something without a commit, such as a setting or a
campaign, use `--since 2026-12-01`. That day is recorded as declared by you.

`outcome.md` is short: what the change was for and its `Success` checks. It can also have a
`Measurement plan` and a `Rollout`, in the same form as in a spec. `wl` asks for your answer before it
uses the document, and again when the document changes, because it can name commands.

After that you use the same commands: `wl learn`, `wl rollout`, `wl confirm`, the board, the new
errors, the case against a decision and `wl plan start --after`. The dates count from the merge. When
one has passed, its reading is due now, and `wl` says how late it is.

`wl rollout start` takes the same arguments and also asks for the flag and its steps. `wl release 128`
writes the release notes from the title, the description and the commits. The three share one piece of
work, so you can begin with any of them.

**What nobody measured in time.** `wl learn <slug> --baseline` reads the days before the change when
the source can be asked for a period: a command that uses `WHOLELOOP_CHECKPOINT_FROM`, or a tool with
`{window-start}` in its arguments. For any other source, declare the value with
`wl learn <slug> --baseline --metric <name> --value "<value>"`. Without either, the impact table says
`no baseline`. You can still keep the change, and the record says that it was not compared with
anything.

<!-- navigation: npm run docs writes it -->

---

[← Release a change](release.md) · [All the pages](../README.md) · [Follow the work →](../guides/follow-the-work.md)
