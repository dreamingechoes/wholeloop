# Split an initiative

Take an idea that is too large for one change to its result, with a change for each part.

<!-- contents: npm run docs writes them -->
- [Plan it in slices](#plan-it-in-slices)
- [Publishing a plan](#publishing-a-plan)
- [Releasing an initiative in parts](#releasing-an-initiative-in-parts)
<!-- end of the contents -->

## Plan it in slices

An idea larger than one change becomes an [initiative](../concepts.md#initiative). `wl plan start
<slug> --type initiative "<goal>"` writes a product requirements document (PRD) skeleton in
`initiative.md`. It holds the problem, hypothesis, audience, goal, acceptance, measurement plan,
rollout, launch, risks, out of scope and two to seven slices.

From a frame, the problem and success measure start the hypothesis and first measurement row. From a
brief, its answer starts the Problem. Use `--prd <path>` to import Markdown and see which recognised
sections still need filling in.

`wl plan approve` checks the PRD sections and the slices, records the approved document, and prints
the command for the first slice. Each slice is then planned, built, reviewed and released as a
change of its own, started with `--in <initiative>`.

`wl` refuses to start a slice until the one before it is merged, so each lands on the ones before
it. A slice that needs none of them, or only some, says so: `(<type>, after none)` or `(<type>,
after <slug>)`.

It can then be built while the others are in progress, in a session of its own and its own worktree;
`wl next` lists every slice ready to start, after whatever else it names first. `wl status` shows
the initiative's progress, the slices in progress, and each slice's place, and a slice's release
notes name it.

A slice adds `Covers: acceptance 1, 2; instruments signup-rate; adds flag new-checkout` under its
slice line as needed. Its start prints the approved Problem and Goal and only its covered
acceptance, measurement rows and flag. The release of a slice ends with `Next: wl next`. To change
an approved initiative, edit its plan and approve it again.

Add slices or remove and reorder unstarted ones. Keep started slices in order with their approved
dependencies, or drop an abandoned slice before removing it. Update any dependencies on a dropped
slice. Approval lists what was added, removed or moved and which dependencies changed. A revision
can leave one merged or in-progress slice.

If none remain, drop the initiative. `wl next` uses the revised plan. When a team follows the work
somewhere else, [publish the plan](#publishing-a-plan) as a milestone with one issue per slice. An
initiative with parts that are useful on their own can [release and measure each
one](#releasing-an-initiative-in-parts).

## Publishing a plan

An approved PRD lives in the files of the person who planned it. `wl plan publish <initiative>`
turns it into a milestone and one issue per slice, so the rest of the team can follow the work and
take part of it.

```text
wl plan publish launch-newsletter            # shows everything, and creates nothing
wl plan publish launch-newsletter --create   # creates what the preview showed
```

The preview has the full text of the milestone and of each issue, says where they go, and warns
when the project is public or when a text names a path of your computer. `--create` refuses when
the plan or its destination changed after the preview, and when you have not answered since. Only
you can publish: a policy or a headless turn cannot.

The team sees:

- **A milestone** with the title of the PRD, its goal, the problem, who it is for, its acceptance criteria, its measures,
  the risks and what stays out.
- **An issue for each slice** that can be read on its own: the problem, what it delivers, the criteria it covers, what it
  leaves out, its risk, flag, scope and metrics, and the issues it waits for. A part without content is left out.
- **The `Type`, `Initiative` and `Slice` lines** that [the factory](queue.md#take-work-from-a-tracker)
  reads. `wl` adds no label, so the factory takes an issue only after a person labels it.

Notes, research and open questions stay with you. The context of an issue comes from three optional lines under its slice
in the PRD:

```markdown
- [ ] single-spaces (fix): Titles show one space between words.
  Covers: acceptance 1
  Why: Copied titles bring repeated spaces, and the list is hard to scan.
  Leaves out: Capital letters; punctuation.
  Risk: Titles inside code samples must keep their spaces.
```

Without `Why`, the issue shows the problem of the whole plan. To give issues the shape of your team, choose a file with
[`issue-template`](rules-and-templates.md#your-own-templates).

They go to the repository's code host, GitHub or GitLab, with the sign-in of its own CLI. If you
follow slices in another tracker, bind `tasks.track` as [the guide explains](../extending/tracker.md#publish-slices-to-another-tracker).

Each item is recorded as soon as it exists. If the connection fails, run the same command again and
it goes on with the missing ones. Hidden marks in each issue let `wl` find one that was created and
never recorded, and a milestone is found by its title and text, so nothing is created twice.

After you revise and approve the PRD, publish it again. New slices get an issue and changed ones are
updated. `wl` replaces only the text between its marks, so what the team writes around it stays, as
do ticked criteria. When somebody edited that text or the title, the issue is left alone and named
in the preview, and so is a milestone after any edit. Slices that left the plan are listed with their links for you to close.

`wl plan start <slice> --in <initiative>` starts from the published issue without `--issue`, and the
commit and the pull request say `Closes #<number>`. `wl status <initiative>` lists every link.

## Releasing an initiative in parts

An initiative has one rollout, which starts when every slice is merged. When some parts are useful
before the rest, the PRD can list them as [scopes](../concepts.md#scope). Each scope has its own
flag, metrics and decision, and does not wait for the others.

In this example, the signup form reaches readers, and shows whether they subscribe, before the
weekly digest exists:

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

Under Rollout, a `### email-signup` and a `### weekly-digest` heading give each scope its flag and
exposure steps. Launch can use the same headings. A scope without a flag or without metrics says
`N/A — <reason>` in that place. An initiative has two to four scopes, with one to seven slices
each, and most need none.

Every metric belongs to a scope. A guardrail can belong to several, and is read for each one in its
own window. Scopes are independent unless one names another with `after`. Here, `send-digest` starts
when `signup-form` and `confirm-address` are merged. `wl plan check` lists every mistake in the
split before you approve it.

After the approval, use the slug of the scope:

```sh
wl rollout email-signup
wl learn email-signup
wl log email-signup
wl drop weekly-digest "<why>"
```

The rollout of a scope starts when its slices are merged or dropped. Its checkpoints count from its
own full exposure, or from its last merge when it has no flag, and read only its metrics. `wl status`
shows one line for each scope under the initiative, and `wl next` offers the work of all of them. The
initiative is done when every scope has a decision or was dropped.

Dropping a scope leaves out the slices that have not started. `wl drop` refuses it while one of its
slices is in progress, or while another scope comes after it.

A revision can add a scope, move a slice that has not started, or split an initiative that had no
scopes, until its rollout starts. A slice in progress goes on as it was. Once the rollout of a scope
has started, that scope keeps its flag and its metrics.

<!-- navigation: npm run docs writes it -->

---

[← Follow the work](follow-the-work.md) · [All the pages](../README.md) · [Work towards a goal →](goals.md)
