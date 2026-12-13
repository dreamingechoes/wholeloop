# Measuring wholeloop

`npm run measure` measures one skill on a copy of the fixture. The command describes the explicit
quota confirmation it needs.

## Milestone smoke run

Run `npm run smoke -- --client opencode --confirm` after the milestone's implementation merges.
Use `--client claude` to run the same fixture on Claude Code. The selected client must already be
installed and able to call its model. Each run spends that client's quota and is outside
`npm run check`. The gate runs the driver with a fixture binary.

Each scenario copies the task-title project to a temporary repository with a bare local origin,
a local pull request record and an isolated wholeloop store. The headless session receives scripted
decisions and the runner advances the fixture's origin for each merge. The standalone scenario
covers a single change and its observation window. The initiative scenario covers two slices, an
observed metric, a file-backed flag, one rollout step and a D+0 checkpoint. The runner applies the
prepared exposure to the fixture file and checks the recorded read-back. The fixture never opens a
real pull request or deploys a site.

The path printed at the end leads to `smoke.md`, or pass `--out <directory>` to place it there. The
report lists the recorded phase after each turn, observed commands and refusals in order, chaining
and cost from `wl cost`. A failed run still writes the report. An incomplete flow or a missed chain
returns a nonzero exit code. This exercises the skills and the sequence on a real client. The
stage trial uses real work to measure the person's decisions and the effect after release.
