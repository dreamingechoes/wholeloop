# Learn from what repeats

Find what goes wrong again and again, and write it where the next change reads it.

## Lessons

`wl lessons` (or `/wl-learn` without a slug) reports patterns that recur across recorded runs, each
with its evidence and a suggestion: checks or criteria that keep failing on the first attempt,
criteria `wl` cannot verify, builds that run out of attempts or need follow-ups, a base that already
fails, and changes the person sent back after release, with their reasons.

When nothing recurs, it says what it looked for. It changes nothing. The same lessons, for the
current repository only, end the output of `wl plan start` and `wl build start`, so the next spec
and build can avoid them.

When criteria kept failing first, the lesson shows what each build's failing command printed, or the
build's own note. When a build's notes describe something since fixed, `wl lessons --retire <build>
--note "<why>"` stops lessons, and the plans that print them, from repeating them; the build still
counts, and `wl lessons --json` lists retired notes with their reason.

A lesson about something the repository always does belongs in its guidance.

Each lesson ends with its id in brackets, such as `[own-check]`, and `wl plan start <slug> --lesson
<id>` starts a docs change that adopts it: the spec, the build, the review and the merge are the
usual ones, so the guidance line is approved and can be undone like any other change.

The run records the lesson and its builds, `wl status` shows it, and the release notes name it. Once
merged, `wl lessons` follows it under `Adopted:`, counting the builds in the repository that started
after the merge and those that repeated the pattern.

With fewer than three it is too early to tell; when two repeat it, the guidance has not helped yet,
and the person can revise it or remove it. An adopted lesson is not reported as current, nor printed
when a plan or a build starts, unless it recurs after the merge.

<!-- navigation: npm run docs writes it -->

---

[← Know what a step costs](costs.md) · [All the pages](../README.md) · [Stop, drop or clean up →](stop.md)
