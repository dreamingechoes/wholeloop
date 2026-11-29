# Independent review experiment (#40)

Builds for measuring `/wl-review` (`skills/wl-review`), adopted after this experiment (#65).

- `cases/<name>/`: builds of the measurement fixture, each with one seeded defect. Every case
  passes the fixture's checks and the spec's criteria, so only a review could catch it:
  - `missing-edge-case`: collapses pairs of spaces, so three spaces still leave two;
  - `unrequested-change`: also lowercases every title;
  - `quadratic-loop`: collapses one pair per pass over the whole string.

Run a case with `npm run measure -- --skill review --case <name>`: the build is left uncommitted,
as when the person asks for a review. Review a real, committed build with
`npm run measure -- --skill review --repo <path> --commit <sha> --spec <file>`.
