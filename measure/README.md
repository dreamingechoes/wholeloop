# Measuring wholeloop

`npm run measure` measures one skill on a copy of the fixture. The command describes the explicit
quota confirmation it needs.

## Milestone smoke run

Run `npm run smoke -- --client opencode --confirm` after the milestone's implementation merges.
Use `--client claude` to run the same fixture on Claude Code. The selected client must already be
installed and able to call its model. Each run spends that client's quota and is outside
`npm run check`. The gate runs the driver with a fixture binary.

The runner copies the task-title project to a temporary repository, installs the skills there, and
gives it a bare local origin, a local pull request record and an isolated wholeloop store. The client
continues the same headless session. The runner sends scripted replies for the spec, the build and
learn, and advances the fixture's origin when it simulates the review and merge. Release waits for
a separate message that ends the fixture's observation window before learn. The fixture never opens
a real pull request or deploys a site.

The path printed at the end leads to `smoke.md`, or pass `--out <directory>` to place it there. The
report lists the recorded phase after each turn, observed commands and refusals in order, chaining
and cost from `wl cost`. A failed run still writes the report. An incomplete flow or a missed chain
returns a nonzero exit code. This exercises the skills and the sequence on a real client. The
stage trial uses real work to measure the person's decisions and the effect after release.
