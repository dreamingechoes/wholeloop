# AGENTS.md: working on wholeloop

wholeloop takes an idea to a reviewed pull request: plan a spec, build it against the target
repository's own checks, commit exactly what passed, open a pull request. Read issue #1 first.

## Where things are

- `src/` the `wl` core (TypeScript). `skills/` client-neutral skills. `adapters/<client>/` the only
  place that may know about a specific client. `measure/` live measurement, not shipped.
- `docs/` the documentation. `docs/pages.md` lists every page in its order, and
  `docs/contributing/documentation.md` says how to write one. `npm run docs` writes the links between them.
- `site/` the page that presents wholeloop. `node scripts/site.mjs <folder>` puts it together to look at it.
  It links to the documentation and promises nothing that is not there.
- `.agents/skills/` how to make the changes that come back, such as adding a client, a tracker or a setting.
  They are for this repository and are not shipped. `.claude/skills` is a link to them.
- Plans, tasks and decisions are GitHub issues, milestones and the wholeloop Project. Read an issue
  with `gh issue view <n>`. Decisions carry the `type: decision` label.

## Layers

| Layer | Where | Imports |
| --- | --- | --- |
| Base | `src/contracts`, `src/shared` | Only the base |
| State | `src/state` | The base |
| Parts | Every other folder of `src`, and `adapters` | The base, the state and other parts |
| Commands | `src/cli`, and each `command.ts` or `*-command.ts` | Everything |

- `scripts/layers.json` says the layer of each folder. The gate fails for a folder without one, for an
  import that goes up, and for files that import each other in a circle.
- What a part needs from a command moves to a file of its own beside it. An entry only reads arguments,
  calls parts and prints.
- Parts import each other in one direction. The pairs that still do it in both are listed there with a
  reason, and that list only gets shorter.

## How to work an issue

1. Take the next issue in Todo, in the current milestone, whose dependencies are closed. Move it to
   In progress.
2. Read the whole issue, the decisions it links and the code it touches before writing anything.
3. Deliver it end to end: code, tests and any README change in the same change.
4. Run `npm run check`. Trust only its final `CHECK PASS` or `CHECK FAIL` line.
5. Wait for every CI job to be green before merging a pull request. Tick the acceptance criteria.
   Close the issue with a comment saying what was verified and how.
6. If the issue turns out too large or unclear, split it or ask in a comment before coding.
   If a choice changes a decision, open a new `type: decision` issue that links the old one.
7. Keep the plan true. After closing an issue, look for its number in the open issues and milestones, and
   correct what the work changed: names, commands, scope, dependencies and criteria. Close with its reason
   what is no longer needed. After closing a milestone, do the same with the whole next one before starting
   it. Never make a criterion weaker to close something: only the maintainer changes a threshold or a decision.

## Code

- TypeScript strict, ESM, Node >= 22.13. No runtime dependencies without a reason in the commit body.
- A file of `src` or `adapters` has at most 600 lines and a function at most 150, comments included. The
  gate checks it. What was longer is in `scripts/sizes.json`, and can only become smaller.
- Small modules with one responsibility. Keep I/O (filesystem, processes, git, gh) at the edges, in
  `src/shared/` helpers or a command's entry point, so the logic stays pure and testable.
- `docs/contributing/code.md` says where each decision is made and which tests prove it. Update it with
  the code: the gate fails when a function of it moves, or when a new file writes on the code host.
- An exported function or class has a `/** */` comment with what its name and types do not say: what it
  guarantees, when it refuses or why it exists. An editor shows it alone, so it names nothing that is only
  clear beside its neighbour. Export only what another file uses. The gate checks both.
- Every module starts with a one- or two-line comment saying why it exists. Comments explain
  constraints and rejected alternatives, never what the code already says.
- Every command supports `--json`, printing one object with a `schema` field such as
  `wholeloop/check@1`. Human output is short. Errors say what to do next.
- Exit codes: 0 success, 1 negative result, 2 usage error, 3 refused precondition, 4 unexpected.
- Never trust the agent's own report: anything that claims success reads it from recorded state.
- Only `wl` writes the per-user store, and only through `src/state/` (#6, #17).

## Skills

- `skills/<name>/SKILL.md`, at most 80 lines, front matter `name` and `description`.
- Guidance the skill needs only at one step lives in `skills/<name>/references/*.md`, at most 150
  lines each, and the skill says when to read it (#35).
- How to do a step well lives in `guides/<name>/<step>.md`, which `wl` hands to the model of the step
  (#581). At most 150 lines, or 300 in a guide that a person chooses for its detail.
- Client-neutral wording. Each `wl` call is one plain command: no pipes, heredocs, `cd`, `&&`, or
  variable assignments, so a single permission rule covers it.
- The agent edits files with its normal editing tools and never writes JSON for the core.

## Tests

- Vitest. Table-driven where there are several cases. Real temporary directories and git
  repositories over mocks. Replace `gh` and client binaries with small fixture scripts on PATH.
- Start serial cases from `tempRepo` and `repeatFixture` in `test/helpers/temp.ts`.
  Reuse `repeatCommittedBuild` when the test starts after a checked commit. Fixtures own their
  checkout, index, records and local remote, and are restored before each case. Run the CLI
  in-process through `memoryIo` unless the case exercises a native process boundary. Use the
  single-file Node test command for a fixture with one test file, keeping discovery scenarios.
- No test finds a client of the computer: the setup takes them out of the PATH, because one would spend the
  tokens of whoever runs it. Each fixture brings its stand-in, and its cases name it with `--client`.
- Files share the modules of their worker, so a project that `repeatFixture` prepared in a fixture
  module also serves the next file. Put back every variable, clock and folder that a case changes:
  `test/helpers/file-state.ts` fails the file that does not.
- Create fixture commands with `writeExecutable`. A new executable costs about 150 ms on its first
  run on macOS, so fixtures link to one shared copy and find their folder from how they were called.
- The gate (`npm run check`) should stay under 360 seconds, and prints the margin that is left. The
  total only warns, and only locally. A file that takes over 20 seconds is measured again alone,
  and fails the local gate when it is slow there too. CI enforces neither. Live measurement is never
  part of the gate.
- A limit of time in a test only ends what would never end, so give it minutes. Wait for a state with
  `eventually`, and never expect that something is done within a few seconds: the computer can be busy.
- The tests open ports of 127.0.0.1 and read processes with `ps`. Where a sandbox forbids either, the
  gate ends with `CHECK FAIL (environment)` and names it: nothing is skipped because of it.
- No result depends on the day of the run. A fixture with its own clock takes every date from it, and a
  test with the real clock has no date that arrives. `npm run test:later` runs the tests 400 days
  ahead. A program that a test starts with an environment of its own needs `NODE_OPTIONS` in it, or it
  stays in the day of today. Run it after adding a date to a test. The pipeline runs it too, and the gate does not.
- The oldest Git the gate has passed with is 2.39.5, from Debian 12. A case that needs a newer one
  skips itself with the reason, and only when Git says that it lacks the feature.

## Commits

- Conventional Commits: `<type>(<scope>): <description>`, imperative, lowercase, no period, subject
  at most 72 characters. The body says why, what was rejected and how it was verified.
- Reference the issue: `Closes #n` or `Refs #n`.
- No attribution to tools or assistants, no backticks or `$(...)` in messages.
- Never bypass the pre-push hook. CI and the hook use the same subject-checking script.

## Writing

- English for everything in the repository and in issues. Plain, direct sentences.
