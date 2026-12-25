# Planning an initiative

Plan an initiative when a spec would need more than seven criteria, when a reviewer should judge
parts separately, or when part of the change can ship usefully before the rest. An initiative has
two to seven slices, each a small change that leaves the project working after it merges.
When some parts are useful and measurable before the rest, read `scopes-guide.md` as well. Most
initiatives need no scopes.

## Start the PRD

Run `wl plan start <slug> --type initiative "<goal>"`. It writes a PRD skeleton at the printed
`initiative.md` path. When it starts from a frame, it uses the problem and success measure for
the initial hypothesis and first measurement row. From a brief, it starts the Problem from
the brief's answer. Add `--prd <path>` to import Markdown already written. The command keeps
recognised sections and lists what still needs filling in.

Ask at most three questions in one message, only when the answers would change the PRD. Run
`wl plan check <slug>` before and after the answers. The `prd-budget` setting measures PRD planning
separately, with a default of 25,000 output tokens.

## Complete the sections

- **Problem.** State what happens today, with the evidence that supports it.
- **Hypothesis.** Say what change you expect to help and what result would support it.
- **Who it is for.** Name the people affected and who owns the decision.
- **Goal.** Describe the outcome for the whole initiative in one or two sentences.
- **Acceptance.** List observable results in order, as a numbered list or a checklist. Slices refer
  to the list positions.
- **Measurement plan.** Keep adoption and guardrail metrics in the same table. The Source names
  a point such as `metric.signup-rate`, or `person: dashboard`. An unbound point is read through the person until a
  channel is bound. Use `wl config detect` to show the person recipes for unbound
  points and their source. The person chooses whether to apply one. Add `Checkpoints: D+7, D+30` when the
  person chooses observation dates counted from full exposure or the merge.
  A person’s baseline uses `2% (declared 2026-12-01 · dashboard)`. Prose may sit around the table.
- **Rollout.** Start with `Flag: flag.<name>`, then list exposure steps in increasing percentage
  order, with an entry criterion, exit criterion and rollback rule at each step. Cite bound
  measurements with `checked by metric "<name>" <target>`. Use `always` or `none` for an
  unconditional check or an absent rollback trigger.
- **Launch.** Name the audience and the channel where they hear about the change. Add a Message column when the plan already has the first draft.
- **Risks.** Explain what could go wrong and how the work handles it.
- **Out of scope.** State what the initiative leaves for later.
- **Slices.** List the pieces in the order they should be reviewed and merged.

Fill each section, or use `N/A — <reason>` when it does not apply. Problem, Goal, Acceptance
and Slices are required. When `wl plan start` prints `Template:`, the skeleton already has the
team's sections: follow its comments, and answer the ones it adds in the same way. Resolve open questions with the person before approval.

```markdown
## Measurement plan
| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| signup-rate | adoption | 2% (measured 2026-12-01 · weekly report) | at least 3% | metric.signup-rate | one week | close Friday |

## Rollout
Flag: flag.new-checkout

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 10% | Smoke passes | Signup rate reaches 3% | Errors double |

## Launch
| Audience | Channel |
| --- | --- |
| Customers | Release notes |
```

Use the baseline label that fits the evidence. The labels are `measured <date> · <how>`,
`unverified — <why>`, `inherited — <where>`, `none by construction` and `not instrumented`.
Name an instrumentation slice for any metric marked `not instrumented`.

## Cover the parts each slice delivers

Use a two- to five-word kebab-case slug with its change type. An indented `Covers:` line names
the acceptance items, the metrics this slice instruments and the flag it adds. Include only
parts the slice implements.

```markdown
- [ ] shorten-form (feat): Keep the required fields in the signup form.
  Covers: acceptance 1; instruments signup-rate; adds flag new-checkout
  Why: Half of the visitors leave at the form, which asks for a phone nobody uses.
  Leaves out: The confirmation email; accounts that already exist.
  Risk: The billing export reads the phone, so it has to accept an empty one.
- [ ] explain-confirmation (feat, after shorten-form): Explain the confirmation step.
  Covers: acceptance 2
```

Whoever takes a slice may see only its issue, so say there what they would otherwise ask. `Why` is what
is wrong today for this part, `Leaves out` has what they could add by mistake, separated by semicolons,
and `Risk` is what can break. Leave out a line that would only repeat what the slice delivers. Without `Why`, the issue shows the Problem of the PRD.

Give a slice its difficulty after the type when it is not normal, with the reason under it:
`(feat, hard, after shorten-form)` and an indented `Why hard: two services must agree`. The
levels are `easy`, for one known place with an existing pattern, and `hard`, for parts that must agree,
data that changes shape, concurrency, security or money. Each slice passes its own to its spec.

Without an `after` clause, a slice waits for the previous one. Use `after none` for an independent
slice or name the earlier slices it needs. Keep each slice to one spec of three to seven criteria.

Read the `Rules:` files before planning and use a printed import or publication hand-off for its draft.
Run `wl plan check <slug>` and show the PRD for approval. When the person approves, or at once
with `Approvals: none`, run `wl plan approve <slug>`. After any edit, check again before approval.
Follow the printed command for the first slice when chaining is on. `wl next` lists other ready
slices. A slice starts with `--in <initiative>` and reads the approved Problem, Goal and only its
covered parts. Write the slice's spec as the guide at its `Guide:` path says. Slices inherit the initiative's
Rollout and Launch. Do not repeat its Rollout section in a slice spec. A standalone change can
use the same Measurement plan, Rollout and Launch sections in its own spec when needed.

## Publish an approved PRD

After the approval, offer once to publish the plan when a team follows the work: it becomes a
milestone with one issue per slice. Leave it out when the person works alone or does not answer.

1. Run `wl plan publish <slug>`. It creates nothing. Show the person where it goes, the titles, and
   every warning: a public project, paths of their computer, issues left alone and dropped slices.
2. Ask whether to publish it, and wait for the answer. The approval of the PRD is not that answer.
3. Run `wl plan publish <slug> --create`. If it stops halfway, run it again: it creates only what is
   missing. If it shows a new preview, the plan or its destination changed, so ask again.

A published slice starts from its issue without `--issue`. After a revision, run the preview again.

## Revise an approved PRD

Edit `initiative.md`, run `wl plan check <slug>` to pin the revision and show the changes before
reapproving. Follow the printed slice or rollout step when it says `in this turn`.
Add slices or remove and reorder unstarted ones. Keep started slices in order with the dependencies
they started with. Drop an abandoned slice before removing it, and update any dependencies on it.
Use `wl next` to see what the revision makes ready. If nothing remains, use `wl drop <initiative>
"<reason>"`. An initiative is done when every listed slice is merged or dropped.
