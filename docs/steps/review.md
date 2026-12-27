# Review a change

Have the change read by somebody who did not write it, and hold it back until it is good enough.

<!-- contents: npm run docs writes them -->
- [Review a pull request or a branch](#review-a-pull-request-or-a-branch)
- [Review from several angles](#review-from-several-angles)
- [Hold a build back until its review is good enough](#hold-a-build-back-until-its-review-is-good-enough)
<!-- end of the contents -->

## Review a pull request or a branch

For a teammate's pull request or a branch, invoke the review skill with its number, URL or branch
name. `wl review start <target>` pins the head, writes `change.diff`, `description.md` and
`commits.txt` in the printed work folder, and lists the repository's review rules. Without an
approved spec, the pull request description and readable linked tracker items supply its intent.

A repeat review compares from the last finished review's head and includes earlier findings and new
comments. Record each finding with `wl review finding <id> --file <path> --line <n> --note
"<finding>"`. `wl review finish <id>` finishes the local report. The person may publish it with `wl
review finish <id> --post` from their terminal.

## Review from several angles

One reviewer with many questions gives most of its attention to the first problem it sees. `wl review run`
asks each question to a reviewer of its own, all at the same time:

```text
$ wl review run sort-by-date
Reviewing sort-by-date from 4 angles, with up to 8 turns, or 16 if they have to be repeated.
  correctness  codex
  security     claude example-large
  guidelines   codex
  tests        codex
  second look  codex
Usually: 2 to 4 minutes and 20k to 45k output tokens (9 reviews with these angles)

  correctness  10
  security     10
  guidelines    8  1 important
  tests         5  1 serious
1. serious, tests: test/sort.test.js:14
   The test compares the list with itself, so it cannot fail.
2. important, guidelines: src/sort.js:3
   Dates are parsed by hand, and CONTRIBUTING.md asks for parseDate.
Not counted: 2 minor, 1 refuted. wl review show sort-by-date lists them.
```

It takes a slug, a branch, or the number or URL of a pull request. A build can be reviewed before its commit,
once its files passed the checks.

| Angle | What it asks |
| --- | --- |
| `correctness` | Does it do what the spec says, also for inputs that no test tries, and nothing else? |
| `security` | Can data from outside reach something without being checked? Does it show or keep something it should not? |
| `guidelines` | Does it follow the written rules of the repository, and the way it already solves the same problem? |
| `tests` | Would each new or changed test fail if the behaviour were wrong? |
| `performance` | Does it repeat work for each item, or do in a loop what could be done once? |
| `simplicity` | Does it write again something that exists, or leave code that nobody uses? |

A team can add [questions of its own](../extending/angle.md#the-file), such as whether a screen uses the
design system. `wl review angles` lists all of them, with who wrote each one and what would answer it.

The first four are the default. `review-angles` chooses others, and `--angles security,tests` does it for one
review. `review-parallel` says how many work at the same time.

- **Each reviewer reads and records, and nothing else.** It gets the spec or the description, the change, the
  rules for those files and its question, in a checkout of its own. It cannot edit, run checks, commit or
  publish. If a file of that checkout changes, the review does not count.
- **Every finding has a place and a level.** `serious` is a wrong result, a broken contract, a security problem
  or lost data. `important` should be corrected before the merge. `minor` is the rest. A line that the change
  does not touch counts only when the reviewer says how the change makes it a problem.
- **A second reviewer tries to refute** what is serious or important. A finding falls only with a reason, and
  stays when nobody can tell.
- **`wl` counts, not the model.** An angle starts at 10 and loses 5 for each serious finding and 2 for each
  important one. The scores are not added up, so a good one cannot hide a bad one.
- **An angle without an answer** is asked once more. After that it shows `no answer`, the review is incomplete
  and the command ends with 1. Run it again to ask only for what is missing, also after an interruption.

Each angle can have its own client and model, and so can the second look:

```sh
wl config set review.security.client claude --user
wl config set review.security.model example-large --user
wl config set review-refute-model example/other --user
```

`--client` and `--model` cover the whole review. Then come the settings of the angle, `review-client` and
`review-model`, and `run-client` and `run-model`, those of the repository before yours. Each client sends the
change to its own provider and spends from that account, so the list appears before anything starts. A client
that is not installed stops the review there.

`wl review show <target>` lists everything that was found, also what does not count and why. `wl cost --by angle`
shows how many findings of each angle and model were confirmed or refuted, and what they cost. It cannot know what
nobody found. Nothing is published: `wl review finish <id> --post` is still yours to run from your terminal.
An [unattended run](../guides/unattended-reviews.md#review-the-build-from-several-angles) can use the same review.

More angles cost more. In a measurement with eight small builds and one model, a single reviewer and four angles found
the same six seeded defects, and the angles used almost four times the output tokens. `/wl-review`, or `run-review on`
in an unattended run, is enough for many small changes. Your own numbers are in `wl cost --by angle`.

## Hold a build back until its review is good enough

A review is advice unless you set a minimum. With one, `wl build commit` refuses a build until every angle reaches it,
on exactly the files that passed the checks:

```sh
wl config set review-minimum 10 --user
```

```text
build → checks and criteria → review → every angle at the minimum? → approval → commit → pull request
  ↑            failed │                          no │
  └───────────────────┴──────────── findings ───────┘
```

`wl build finish` asks for the review once the checks pass, and `wl review run <slug>` does one round:

```text
Review of sort-by-date, round 2 of 3 (minimum 10, set by you)
               round 1   round 2
  correctness        10        10
  security           10        10   not touched
  guidelines          8        10
  tests               5        10
Passed on the files that passed the checks.
```

- **Each finding is corrected or answered.** The build changes the code, or says why it is right with
  `wl build answer <slug> <number> "<reason>"`. The second reviewer judges the answer, and never the build that wrote it.
  When the approved spec is what stops the correction, `--spec "<what it has to decide>"` says so, and the spec can change first.
- **Every check runs again** after a correction, because it can break something else.
- **The first round reads everything.** Each reviewer is told that nobody reads the whole change again, and the build gets
  all of it at once. Small findings come without a number, to be corrected with the rest.
- **The next round looks at the correction.** An angle that found something reads its findings, the answers and what
  changed. It counts what the correction brought, and anything serious. Something important in a part that it had already
  read is recorded as found late and holds nothing back, unless it says how the correction causes it.
- **A content angle waits.** One that reached its minimum with nothing to correct is not asked while another has something
  open. Then it reads everything that changed since its own last reading, before the build passes.
- **What comes later counts too.** A follow-up of the pull request needs its own review. Bringing the base in needs
  one only when it touches the files of the change.

A 10 means that nobody confirmed a serious or important finding. It does not mean that there is nothing to find. Minor
remarks are listed and hold nothing back, because there is always another one.

The review takes nobody's place. After it passes, your [approvals](../reference/settings/approvals.md#what-stops-for-you) decide what follows: with `spec-and-result`
you see the change with its scores and approve it, and with `spec` or `none` the build goes on to its commit and pull
request. [Unattended runs](../guides/unattended-reviews.md#hold-an-unattended-build-back) go round by themselves.

The rounds end without a commit after `review-rounds`, or after one that closed no finding, since another would repeat
it. The work stays where it is, and you choose:

| Choice | Command |
| --- | --- |
| Give it more rounds | `wl build start <slug> --review-rounds <n>` |
| Accept what is open | `wl review accept <slug> --note "<why>"` |
| Drop the work | `wl drop <slug> "<why>"` |

Only you can accept. The pull request then shows what was open and your reason, and a later change needs its own review.
It always shows the last scores, who reviewed, the rounds, what was refuted, and what is left: the small findings and the
ones that came late, also about the plan. The late ones are for you to weigh, because no second reviewer checked them.

An angle can have a minimum of its own, with `review.<angle>.minimum` or `minimum` in its file. When the repository and you
both set one, the higher counts. A build keeps the minimum and the angles that it started with, so lowering them does not let
work in progress through. `wl config set review-minimum none --user` turns it off for the next ones.

<!-- navigation: npm run docs writes it -->

---

[← Build a change](build.md) · [All the pages](../README.md) · [Open a pull request →](pull-request.md)
