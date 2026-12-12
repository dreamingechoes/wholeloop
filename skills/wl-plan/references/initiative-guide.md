# Planning an initiative

Some ideas are larger than one change: "let readers subscribe by email" is a signup form, a
confirmation flow and a weekly digest, each worth reviewing on its own. Plan those as an
initiative: an approved list of slices, each then planned, built and released as a change of its
own, in order unless a slice says it needs none of the others. Read this when an idea needs more than one change.

## When to slice

Propose an initiative, and ask the person, when any of these holds:

- The spec would need more than seven criteria.
- The idea has parts a reviewer would want to judge separately, such as a data change and the
  screen that uses it.
- Part of it could ship and be useful before the rest exists.

Otherwise plan one change: an initiative costs a plan and a review per slice.

## What a good slice is

- **Small.** One spec of three to seven criteria, reviewable in one sitting.
- **Working on its own.** After each slice is merged the product still works and nothing is half
  visible: a hidden or unused part is fine, a broken one is not.
- **In order.** Each slice builds only on the ones before it, and `wl` refuses to start one until
  the one before it is merged. List them in the order to review and merge them.
- **Independent when they can be.** A slice that changes different files from an earlier one, and
  is useful without it, can say so: `(feat, after none)`, or `(feat, after signup-form)` when it
  needs only that one. It can then be planned and built in its own session while the others are
  still in progress. Mark it only when both hold; when unsure, keep the default order.
- **Named like any change.** A 2 to 5 word slug and a change type, such as `signup-form (feat)`.
- **One slice delivers the measure.** Planned from a framed problem, ask which slice changes what
  its success measure observes, and mark it: `(feat, measures)` or `(feat, after none, measures)`.
  Only that slice starts its Success section from the measure; the others write their own.

Two to seven slices. With one, plan a change; with more, split the initiative.

## Steps

1. Start it, with a slug for the whole initiative and its goal:

   `wl plan start <slug> --type initiative "<the goal>"`

2. Ask questions only when an answer would change the slices: at most three, in one message.
   Run `wl plan check <slug>` before and after them, and do what its `Next:` line says.

3. Create the initiative at the printed path in one write:

   ```markdown
   ---
   slug: <slug>
   type: initiative
   status: draft
   ---
   # <A short title>

   ## Goal
   <One or two sentences: what the whole initiative changes.>

   ## Context
   <What exists today and why this is needed.>

   ## Slices
   - [ ] <slice-slug> (<type>): <What this slice delivers, in one sentence.>
   - [ ] <slice-slug> (<type>): <What the next one delivers.>
   - [ ] <slice-slug> (<type>, after none): <What an independent one delivers.>

   ## Out of scope
   - <What the initiative deliberately does not do.>

   ## Open questions
   ```

4. Show the person the initiative; apply what they ask and show it again. When they approve, or
   at once with `Approvals: none`, run `wl plan approve <slug>`. If it lists problems, fix them,
   show the person what changed, and run it again.

5. It prints the command that plans the first slice; `wl next` lists every slice ready to start,
   and the person runs each extra one in a session of its own. Each slice is then a normal plan:
   start it with that command, which records its initiative, and write its spec as
   `spec-guide.md` says. The spec covers that slice only; later slices stay out of scope.

## Changing an approved initiative

Edit `initiative.md`, show the person what changes, and run `wl plan approve <slug>` when they
agree. Add slices or remove and reorder ones that have never started. A started slice keeps its
order relative to the other slices still listed and keeps the dependencies it started with.

Keep a smaller slice when it still delivers something useful on its own. If the person decides
to abandon a started slice, run `wl drop <slice> "<reason>"` first, then remove it from the plan.
Change any `after` line that waits for it, including the default dependency on the previous
slice. Put literal text such as `<year>` in backticks in a slice's description.

Approval lists the added, removed and moved slices. Run `wl next` to see what the revised plan
makes ready. A revision can leave one merged or in-progress slice. If none remain, use
`wl drop <initiative> "<reason>"`. The initiative is done when every listed slice is merged
or dropped.
