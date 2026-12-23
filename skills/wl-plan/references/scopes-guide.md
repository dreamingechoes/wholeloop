# Splitting an initiative into scopes

A scope is a part of an initiative that is released, measured and decided on its own. Most
initiatives have none: one flag, one set of metrics and one decision for all their slices.

## When to split

Propose scopes when all three are true:

- Each part is useful to someone before the others exist.
- Each part can be judged by its own metrics, or there is a clear reason why it has none.
- Waiting for the whole would delay a release or mix the results of the parts.

Keep one initiative without scopes when the work only makes sense complete, when one metric would
decide everything, or when the parts are only steps of the build. Slices already cover those.
Plan separate initiatives when the parts answer different problems.

Tell the person which parts you propose and what each one lets them decide. The split is theirs
to approve with the PRD.

## Write the scopes

Add a `## Scopes` section before Slices with two to four scopes. Each has a two- to five-word
kebab-case slug, what it delivers, and an indented `Measured by:` line that names rows of the
Measurement plan. Every slice names its scope with `in`, after its type:

```markdown
## Scopes
- [ ] email-signup: Readers can subscribe from any post.
  Measured by: signup-rate, form-errors
- [ ] weekly-digest (after email-signup): Subscribers receive one email a week.
  Measured by: open-rate

## Slices
- [ ] signup-form (feat, in email-signup): Add the form to every post.
  Covers: acceptance 1; instruments signup-rate; adds flag email-signup
- [ ] confirm-address (feat, in email-signup): Confirm the address before the first email.
  Covers: acceptance 2
- [ ] send-digest (feat, in weekly-digest): Send the posts of the week.
  Covers: acceptance 3; instruments open-rate; adds flag weekly-digest
```

- **Metrics.** Every row of the Measurement plan belongs to a scope. A guardrail can belong to
  several, and is read for each one in its own window. An adoption metric belongs to one. A scope
  nobody needs to measure says `Measured by: N/A — <reason>`.
- **Slices.** A scope has one to seven. They follow each other inside the scope, as in any
  initiative, and `after` changes that. A slice instruments only metrics of its scope and adds
  only its flag.
- **Order.** Scopes are independent, so their slices can be built at the same time. Write
  `(after <scope>)` only when one needs what another delivers. Its slices then wait until every
  slice of the other is merged.

## Give each scope its rollout

Under Rollout, write one `### <scope>` heading for each, with its flag and exposure steps. Two
scopes cannot share a flag. A scope without one says `N/A — <reason>` under its heading.

```markdown
## Rollout
### email-signup
Flag: flag.email-signup

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 25% | always | metric "form-errors" at most 5% | none |
| 100% | always | always | none |

### weekly-digest
Flag: flag.weekly-digest

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
| 100% | always | always | none |
```

Launch can use the same headings when the parts are announced apart. Checkpoints stay in the
Measurement plan and apply to every scope, counted from its own full exposure, or from its last
merge when it has no flag.

## After approval

- The person rolls out, measures and decides each scope by its slug, with `wl rollout <scope>`
  and `wl learn <scope>`. Slices still start with `--in <initiative>`.
- `wl drop <scope> "<reason>"` leaves out its unstarted slices. It is refused while one of its
  slices is in progress and while another scope comes after it.
- The initiative is done when every scope has a decision or was dropped.

## Change the scopes

Edit `initiative.md`, run `wl plan check <initiative>` and ask for approval again. A revision can
add a scope, move an unstarted slice to another one, or split an initiative that had none, while
the rollout has not started. A slice in progress goes on as it was. A scope whose rollout has
started keeps its flag and its metrics.
