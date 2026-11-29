# Independent review experiment (#40)

A prototype of `/wl-review`, kept here until measurement shows whether it belongs in the loop.
It is not installed by `wl install`.

- `SKILL.md`: the prototype skill. It reads the approved spec, the build's diff and the
  repository's guidance, and reports findings.
- `cases/<name>/`: builds of the measurement fixture, each with one seeded defect. Every case
  passes the fixture's checks and the spec's criteria, so only a review could catch it:
  - `missing-edge-case`: collapses pairs of spaces, so three spaces still leave two;
  - `unrequested-change`: also lowercases every title;
  - `quadratic-loop`: collapses one pair per pass over the whole string.

Run a case with `npm run measure -- --skill review --case <name>`, or review a real build with
`npm run measure -- --skill review --repo <path> --commit <sha> --spec <file>`.
