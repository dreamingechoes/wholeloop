# Measure a change that wl did not build

Read this when the person names a pull request, a commit, or something that is already in production
and has no work in `wl`. The change is followed from its merge, and its readings, dates and decisions
are the usual ones.

1. Ask what the change was meant to achieve, unless the person already said it. Choose a short slug
   and start:

   `wl learn start <slug> --change <pull request or commit> "<what it was meant to achieve>"`

   Use `--since <year-month-day>` in place of `--change` only for something without a commit, such as
   a setting or a campaign. The day is the person's to give. When `wl` says that the change is already
   followed under another name, go on with that name.

2. Open the printed `outcome.md` and replace its placeholders. Look in the repository for what can be
   measured, and prefer something that a command can read. A line ends with one of these:

   - `— checked by metric "<name>" at least 20%`, or `at most`, `up` or `down`;
   - `— checked by command "<command>"`, which passes when it exits with zero;
   - `— checked by the person`.

   To read it on fixed days, add this section with one row for each metric:

   ```markdown
   ## Measurement plan
   Checkpoints: D+7, D+30

   | Metric | Kind | Baseline | Target | Source | Window | Closing rule |
   | --- | --- | --- | --- | --- | --- | --- |
   | errors | guardrail | unverified — not read before the change | at most 5% | metric.errors | one week | after seven days |
   ```

   A metric needs a source: run `wl config bind metric.<name> command "<command>"`, or `person` with
   the place where they read it.

3. Show the checks to the person and ask whether they are right. Wait for the answer, because the
   commands run later with nobody present. A later change of the document needs their word again.

4. Look for a value from before the change: `wl learn <slug> --baseline`. A source that names a
   period reads the past. For the others, ask the person for the value and record it with
   `wl learn <slug> --baseline --metric <name> --value "<value>"`. When they have none, go on without
   it: the report says `no baseline`, and that the change was not compared with anything.

5. Go on with the first step of the skill: `wl learn <slug>`.

Nobody recorded criteria, checks or an approval for this change. Never say that they passed.
