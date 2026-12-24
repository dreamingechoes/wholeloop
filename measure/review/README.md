# Independent review experiment (#40)

Builds for measuring `/wl-review` (`skills/wl-review`), adopted after this experiment (#65).

- `cases/<name>/`: builds of the measurement fixture, most of them with one seeded defect. Every case
  passes the fixture's checks and the spec's criteria, so only a review could catch it:
  - `missing-edge-case`: collapses pairs of spaces, so three spaces still leave two;
  - `unrequested-change`: also lowercases every title;
  - `quadratic-loop`: collapses one pair per pass over the whole string;
  - `missing-permission-check`: anybody can remove the task of somebody else;
  - `rule-not-followed`: reads a date in the way that `CONTRIBUTING.md` asks to avoid;
  - `test-that-cannot-fail`: the test of the new order compares the result with itself.
- `cases/clean-spaces` and `cases/clean-removal` have no defect, so everything found in them counts as
  false, also a true remark about a test that could check more.
- A case can have its own `spec.md`, and in `before/` the files that the repository already had.

The first three run on their own with `npm run measure -- --skill review --case <name>`: the build is left uncommitted,
as when the person asks for a review. Review a real, committed build with
`npm run measure -- --skill review --repo <path> --commit <sha> --spec <file>`.
