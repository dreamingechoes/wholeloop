# Measuring wholeloop

`npm run measure` measures one skill on a copy of the fixture. The command describes the explicit
quota confirmation it needs.

## Milestone smoke run

Run `npm run smoke -- --client opencode --confirm` after the milestone's implementation merges.
Use `--client claude` to run the same fixture on Claude Code. The selected client must already be
installed and able to call its model. Each run spends that client's quota and is outside
`npm run check`. The gate runs the driver with a fixture binary.

The run takes a change and then an initiative through the whole loop. `--flow change` or
`--flow initiative` runs only one of them. It cannot be combined with the other modes below.

Pass `--model <model>` to select the model for each turn. The report names it alongside the
client version and store. With an explicit model, OpenCode uses the person's configured database
because provider login and session history share it. Without a model, OpenCode uses a fixture
database. Claude Code uses its existing sign-in. Credentials stay in the client's store. OpenCode skills are installed at user scope inside the temporary client configuration directory, separate from the existing credential database. The work files remain in the fixture's main checkout, with local projections for headless turns.

With `--factory`, pass `--build-model <model>` to plan with `--model` and build with another one. Both
belong to the same client and go through `plan-model` and `build-model`, as a person would set them.
`--review-model <model>` turns `run-review` on with that model. The report then shows its open findings.
The report shows the tokens of each model. For a model on local hardware, OpenCode receives the
address and the model list of the provider the person declared, and none of its other options.

`npm run smoke -- --client <client> --seeded --review-model <model> --confirm` reviews eight builds that
pass their checks: six with one known defect each and two without any, described in `review/README.md`. It
only runs the review of a headless run, and writes what the model found, its tokens and its time to
`seeded.md`. Compare those findings with the known defects by hand. `--angles` runs the review from several
angles over the same builds, and also lists what the second look left out. `--minimum 10` holds each build back
until its angles reach that score, corrects it with `--build-model`, and adds every round and the change that was left.

`npm run measure:speed` prints how long short commands take on your computer, with 10 pieces of open work alone and among
1,000. It makes the records from the ones of `wl tour`, in a temporary folder, and calls no model. Add `--gate` to
time `npm run check` too. Compare two versions on the same computer, with nothing else at work.

`npm run measure:tool` shows what each installed client does when a turn may use one bound tool: what `wl` says of a
server that works, fails, asks to sign in or is not there, and which of three requested tools run. The clients are the
real ones, with a home of their own. A stand-in answers for the model, so it needs no account and spends nothing. Name a
client to measure only that one.

`npm run measure:skill` invokes `wl-qa` in each installed client, once for a build of `wl` and once for a pull request
with one failure that can be shown. It checks that the client gives the skill to the model, that the rule of `wl install`
is enough to run `wl qa run`, that its readers can work from inside that session, and that the case comes back as it ran.
The clients are the real ones with the same kind of stand-in, so it spends nothing. Name a client to measure only that one.

`npm run measure:agent -- --image <image>` takes each client through a whole change in real containers of the
`agent-docker` recipe, with the same kind of stand-in and a policy that requires isolation, so the limits are tried first.
Claude Code and OpenCode are also stopped when they read a file outside. With Codex it shows what a turn can reach, and
that nothing is left after a limit, an interruption or a killed `wl`. The image needs the clients, Git and Node.js.

## A storm of tasks

`npm run storm` sends a hundred tasks through the real factory without a model. The client, the code host and the
queue are scripts that fail on purpose, and a number decides the tasks, what fails in each one and when.

1. Run `npm run storm -- --seeds 10` for the storms 1 to 10. Each one prints how its tasks ended, and a
   result that is the same on every computer. One takes some minutes, with every core at work.
2. When something was not as it must be, it prints the rule, the task and the command that repeats it, such as
   `npm run storm -- --seed 7 --tasks 100`.
3. It also prints the shortest storm that it found with the same failure. Put it in `test/measure/storm.test.ts` with
   the correction, so the gate has that case from then on.

Add `--keep` to leave the projects on disk. In each one, `bin/received.jsonl` has what the host was asked to change and
`store` the records of `wl`. It runs each week on macOS and Linux, and by hand with the workflow `Storm`. Run it before a
version too. To add a failure, give it a name in `measure/storm/plan.ts` and make a stand-in do it.

## A cut of the power

`npm run measure:power` plays small storms in a container whose disk stops in a chosen moment: before an intention, after
it, after the action, after its result, while a file is replaced and just after a decision. The code host, the tracker
and the origin are outside of that disk, so they keep what they were asked. It prints a table with the cuts of each
moment. It needs Docker with Linux containers and a privileged one, and the disk is a file in memory, so nothing of your
computer is at risk. It proves the order of the writes and the recovery. It cannot prove that a real disk keeps its word.

`npm run measure:research -- --client <client> --model <model> --confirm` researches one question with ten known facts
in four sources, once in one conversation and once with a reader for each source, described in `research/README.md`.

`npm run measure:specs -- --client <client> --model <model> --confirm` reviews eight specs that pass `wl plan check`, six of
them with one known mistake, described in `specs/README.md`.

`npm run measure:guides -- --client <client> --small <model> --large <model> --review <model> --confirm` plans and builds
four small tasks with two guides for each model, and applies the rule that decides which guide comes with `wl`, described
in `guides/README.md`.

`npm run smoke -- --client <client> --brief --review-model <model> --confirm` checks a finished brief
with two false findings and an answer that does not follow from them, described in `brief/README.md`.
It writes what the model caught, its false alarms and its tokens to `brief.md`.

`npm run measure:trial` takes samples of the computer while a trial lasts, and makes its tables at the end, described in
`trial/README.md`. It only reads the records of `wl`, and calls no model.

Each scenario copies the task-title project to a temporary repository with a bare local origin,
a local pull request record and an isolated wholeloop store. The runner sets the shell directory to
the fixture before launching the client. The fixture command refuses calls outside that checkout.
The headless session receives scripted
decisions and the runner advances the fixture's origin for each merge. The standalone scenario
covers a single change and its observation window. The initiative scenario covers two slices, an
observed metric, a file-backed flag, one rollout step and a D+0 checkpoint. The runner applies the
prepared exposure to the fixture file and checks the recorded read-back. The fixture never opens a
real pull request or deploys a site. The standalone Success check runs on two loopback origins,
including a preview rehearsal. The initiative report marks preview rehearsal as not applicable.

With `--autonomy`, the standalone scenario begins with a scripted spec approval
and runs `wl run` under a policy that ends at a draft pull request. The initiative
scenario still exercises both slices and the observation window. With `--factory`, the first
scenario watches two labelled tracker items with `wl factory --watch`. The first item leaves one
decision to the person, so its run is parked with a question. The second reaches its draft in the
meantime. The runner then gives a scripted answer, the watch resumes the first run to its draft,
and the runner stops the watch. The answer goes through `wl answer`. That command accepts only the
person's own terminal, so when a client is among the runner's parent processes it refuses, and the
runner records the scripted answer in the isolated fixture store with the same checks on the run.
The report says which of the two happened, and shows each item's cost and the total.

The path printed at the end leads to `smoke.md`, or pass `--out <directory>` to place it there. The
report lists the recorded phase after each turn, observed commands, refusal messages and their
next steps, chaining and cost from `wl cost`. A client error stops its scenario with the client's
message. A failed run still writes the report. An incomplete flow or a missed chain
returns a nonzero exit code. This exercises the skills and the sequence on a real client. The
stage trial uses real work to measure the person's decisions and the effect after release.
