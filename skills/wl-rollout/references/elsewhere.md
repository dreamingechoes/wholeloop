# Roll out a change that wl did not build

Read this when the person names a pull request, a commit, or a flag in production that has no work in
`wl`. The steps, the readings and the decisions are the usual ones.

1. Ask what the change was meant to achieve and which flag controls it, unless the person already
   said it. Choose a short slug and start:

   `wl rollout start <slug> --change <pull request or commit> "<what it was meant to achieve>"`

   Use `--since <year-month-day>` in place of `--change` only when there is no commit. The day is the
   person's to give. When `wl` says that the change is already followed under another name, go on with
   that name.

2. Open the printed `outcome.md` and replace its placeholders:

   - in **Success**, one line for each thing that shows that it worked. It ends with
     `— checked by metric "<name>" at least 20%`, `— checked by command "<command>"` or
     `— checked by the person`;
   - in **Rollout**, the flag as `flag.<name>` and one row for each step, up to 100%. An entry or exit
     can be `always` or end with `checked by metric "<name>" at most 5%`. The rollback can be `none`.

   A metric needs a source: run `wl config bind metric.<name> command "<command>"`, or `person` with
   the place where they read it. The flag takes the same form as `flag.<name>`.

3. Show the checks and the steps to the person and ask whether they are right. Wait for the answer. A
   later change of the document needs their word again.

4. Go on with the first step of the skill: `wl rollout <slug>`. The first reading says how much is
   exposed now, which can already be more than nothing.

Nobody recorded criteria, checks or an approval for this change. Never say that they passed.
