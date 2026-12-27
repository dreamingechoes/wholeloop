# Plan a change

Turn an idea into a short spec, with criteria that can be checked, and approve it.

<!-- contents: npm run docs writes them -->
- [Plan and approve](#plan-and-approve)
- [What a spec has](#what-a-spec-has)
- [Review a spec before you approve it](#review-a-spec-before-you-approve-it)
<!-- end of the contents -->

## Plan and approve

`/wl-plan <idea>`: the agent names the work (a short English slug and its type, such as `feat
finance-tracker-cli`), drafts a short spec with acceptance criteria, and you approve it. Only your
own words approve it: `wl plan approve` records the approval as yours, and says so, unless the
`approvals` setting is `none`.

Before it does, it reads the client's records for a message of yours, or an answer through the
client's question tool, written since the plan last asked you something, and refuses the approval
without one. The same check guards `wl frame decide` and `wl learn --decision`.

Where the records cannot be read, the decision is recorded with `heard: unknown`, and `wl status`
says it was decided without a check that you spoke. In your own terminal it is recorded as yours,
and from anywhere else [it is refused](../guides/policy.md#what-counts-as-your-decision). A second
frame or learn decision names the one it replaces.

One reply can answer different decisions until the session asks a new question. A plan has a budget
of output tokens, `plan-budget`.

Between its steps the agent runs `wl plan check <slug>`, which reads what planning spent from the
client's records, as `wl discover check` does for research, and says to keep going, to write the
spec from 50% of the budget, since writing it costs about as much as the reading before, or to stop
exploring past it.

The budget covers exploring: reading, tracing and asking.

Each check notes whether the spec exists yet, so once it does, the check reports what exploring took
and what writing has cost so far, and `wl plan approve` prints both, such as `Planned in 9.3k: 6.1k
exploring, within its budget of 10.0k, and 3.2k writing the spec.` Without a check before the spec
existed, it prints the total, such as `Planned in 8.2k of 10.0k output tokens.` A plan over budget
is still yours to approve.

Once three plans here have been measured, `wl plan start` also prints the median cost of writing a
spec in this repository. Once the spec exists, `wl plan check` runs the approval rules and records
the planning spend even when it finds problems. Fix those problems and check again before asking for
approval.

A valid spec also prints what you approve: its path, its Goal, its criteria numbered, and the
assumptions and open questions it holds. Asking for approval, the agent gives you the path, those
assumptions and questions, any criterion worth a look and the decisions you did not take, and points
to the spec rather than repeating it.

Lessons from earlier builds are named once, by key, in a line each. For an initiative the check
prints its path, Goal, acceptance items, assumptions and open questions. The approval request pins
the document's hash. If a spec or PRD changes after that request, run `wl plan check` again and show
the revision before asking for approval.

For a feature, `wl plan start` reminds it to propose a `## Success` section, since a change users
notice is worth checking after release. Success is a checklist in the same `checked by` forms, and
when it is not, `wl plan approve` shows a line to copy.

When earlier released work here kept check scripts next to its spec, `wl plan start` lists the five
most recent with the files each merge changed, so a change to the same files reuses them as
regression checks. Scripts named only in Success run before merge when they use the production
origin, at rehearsal, or at learn.

If a later merge touched the same files and did not name a regression script in its approved
criteria, the earlier script is reported as replaced by name and left out of the list.

## What a spec has

The [initiative guide](../../skills/wl-plan/references/initiative-guide.md) shows the formats for the
measurement table, rollout steps and launch audience. Slices inherit their initiative's Rollout
and Launch. These sections can also be used in a standalone change spec. A measurement row names
an adoption or guardrail metric, baseline with provenance, target,
source, window and closing rule. An uninstrumented metric must name its instrumentation slice in
the PRD. Use `N/A — <reason>` for PRD sections that do not apply.

For visible work, the spec starts from the receiving page's composition. Its visual criterion
compares the result with that page at the widths and themes it supports.

A spec has three to seven acceptance criteria, each one observable and ending with how it is
checked:

```markdown
- [ ] `'a  b'` becomes `'a b'` — checked by test "collapses repeated spaces"
- [ ] Data stays out of git — checked by command "git check-ignore data/transactions.json"
- [ ] The archive lists the new topic — checked by app command `curl -fsS "$WHOLELOOP_APP_URL/archive" | grep -q Topics`
- [ ] The date and the reading time fit on one line — checked by the person at 375px width
```

Several checks are joined with "and", as in `checked by command "a" and command "b"`; repeating
"checked by" after "and" reads the same.

`wl plan approve` refuses a criterion without one of these forms, two criteria on one line, a check
left in a line's text where it would never run, and a spec that only the person can check.

A Success command on another origin than the `site` setting is listed as not rehearsed, with both
named, so a misspelt domain shows before approval. During the build, `wl check --for` verifies each
criterion after the checks: the named test must have passed in their output, and `wl` runs each
command itself.

An attempt with a failed criterion is a failed attempt, and the pull request ticks what `wl`
verified, with its evidence, leaving the rest to the reviewer.

## Review a spec before you approve it

`wl plan check` proves the form of a spec: its sections, its criteria and how each one is checked. It cannot tell that
two criteria contradict each other, or that a sentence about today is false. `wl plan review <slug>` asks readers that did
not write it, each with one question:

| Angle | Its question |
| --- | --- |
| `criteria` | Can each criterion fail, do they agree, and would something that nobody wants pass them all? |
| `scope` | Does the text cover what was asked, and only that, with no decision taken in silence? |
| `facts` | Is what it says about today true in the code, and what else uses what it changes? |

Each one reads the text and what was asked, and can look at the code. As in a
[review of a change](review.md#review-from-several-angles), a second reader tries to refute what it finds, and `wl` computes the
score. Without a minimum the result is advice, and nothing starts it but you.

```sh
wl config set plan-minimum 10 --user
```

With a minimum, `wl plan approve` refuses the spec of a change until that exact text reaches it, also under a policy:

```text
$ wl plan review export-limits
Reviewing the plan of export-limits, round 1 of 2, minimum 10: 3 of 3 angles, with up to 6 turns, or 12 if they have to be repeated.
  criteria    5   1 serious
  scope      10
  facts       8   1 important
1. serious, criteria: spec.md:21
   One criterion keeps the rows above the limit, and line 24 says that the export stops there.
2. important, facts: spec.md:9
   It says that the limit is read from the settings. src/export.js:12 has it written.
```

- **The agent corrects what is right** and checks and reviews the text again, for at most `plan-rounds`. The first round reads
  everything, and the next ones what changed since then, with the [same rules as a build](review.md#hold-a-build-back-until-its-review-is-good-enough)
  for what comes late and for the angles that wait.
- **A question is not a mistake.** When only you can decide something, `wl` writes the question under Open questions. The
  agent never answers it to raise the score. Your answer starts the review again, and the question takes no round.
- **You still approve.** You see the spec with its scores. With a policy that covers the spec, one that passed is approved
  under the [same conditions as before](../guides/policy.md): its item, its criteria word for word and no open question.
- **When the rounds end,** give it more with `wl plan review <slug> --rounds <n>`, approve it with what is open with
  `wl plan approve <slug> --accept "<why>"`, or drop it. Only you can accept, and the record keeps your reason.

A PRD can be reviewed in the same way. Its review is always advice, and its approval always yours. `wl cost` shows the
review apart, outside `plan-budget`.

Add [your own questions](../extending/angle.md#the-file) in `.wholeloop/angles/plan/`. There, `when` names the
difficulties that need the question, so an easy fix does not pay for it: `when: normal, hard`.

<!-- navigation: npm run docs writes it -->

---

[← Frame a problem](frame.md) · [All the pages](../README.md) · [Build a change →](build.md)
