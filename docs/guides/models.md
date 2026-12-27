# Choose models

Use the right model for each step and for each difficulty, with the guide that it works well with.

<!-- contents: npm run docs writes them -->
- [Choose a model for each step](#choose-a-model-for-each-step)
- [Choose the model by how difficult the task is](#choose-the-model-by-how-difficult-the-task-is)
- [Choose a guide for each model](#choose-a-guide-for-each-model)
- [Choose the guide that each model reads](#choose-the-guide-that-each-model-reads)
<!-- end of the contents -->

## Choose a model for each step

A spec needs judgement and a wide view of the repository. A build follows an approved spec, and
`wl` checks its result with the project's own commands. So a large model can plan and a smaller
one, for example on your own hardware, can build:

```sh
wl config set run-client opencode --user
wl config set plan-model example/large --user
wl config set build-model local/small --user
```

`plan-client` and `build-client` choose another client for a step. The build includes the
follow-up of a review finding or a failed check. For each step, the first of these that names a
client or a model decides:

1. `--client` and `--model`, which cover every step of the run.
2. The settings of the step, such as `plan-model`. A build looks first at those of its
   [level](#choose-the-model-by-how-difficult-the-task-is).
3. `run-client` and `run-model`.
4. The client you are in, or the default client, with its own default model.

At each level the repository's settings come before yours. A model is used only with the client it
was chosen for: when a step changes the client and names no model, it uses the default of that
client. `wl config show` and `wl doctor --all` tell what each step would use and which setting decides it.

A run keeps the choice it started with, so changing a setting does not affect work in progress. Use
`wl run <slug> --model <id>` to change it for a stopped run. An answer goes back to the client and
model that asked. A run does not start while the client of a later step is missing. Only the client
knows which models exist, so an unknown one stops the run at its step with the client's error.

The reports and `wl cost` add up the tokens of each model. All of them count the same towards the
policy, and the checks and approvals do not depend on the model.

## Choose the model by how difficult the task is

Renaming a label and changing how payments are retried need different models. Say once which one
builds each level:

```sh
wl config set build-model example/medium --user
wl config set build-easy-client opencode --user
wl config set build-easy-model local/small --user
wl config set build-hard-client claude --user
wl config set build-hard-model example/large --user
```

| Level | What it means |
| --- | --- |
| `easy` | One known place to change, a pattern the repository already has, and criteria that a test proves |
| `normal` | The rest, and every spec that says nothing |
| `hard` | Several parts that must agree, data that changes shape, concurrency, security or money, or a design with more than one reasonable answer |

The plan proposes the level in the spec, with `difficulty: hard` in the front matter and the reason
in a line such as `Why hard: two services must agree on the retry`. A slice of a PRD says it as
`(feat, hard)` and passes it to its spec, which can correct it.

`wl plan check` shows the level, the reason and the model that would build, so you see them before
you approve. Change the line to change the choice. After the approval, another level needs a new
approval, like any other change.

- The settings of a level go before `build-client` and `build-model` in the order above. `--client`
  and `--model` still go before all of them.
- `build-easy-model` alone uses the client of the build. Without any of the four settings, the level
  is only information and nothing changes.
- `wl run` and `wl factory` follow the level. With `--parallel`, each slice goes to its own client.
- In a session, the client is already chosen. When your settings build the level with another one,
  `wl plan approve` says so and offers `wl run <slug>`.

**When a task was harder than it looked.** A build that fails its checks twice goes on with the
model of the next level, when that is another one. It uses the attempts, tokens and time that are
left, and never adds any.

The new model starts its own conversation with the approved spec, the change so far and the last
failure. A run moves up once. A refused command, a question for you or an error of the client does
not move it.

The report, `wl log`, `wl cost` and the pull request say so: `Built by local/small, then by
example/medium after 2 attempts.` To keep every build where it started, use `wl config set escalate
off --user`.

**Whether it works.** `wl cost --by difficulty` shows how the builds of each level went with each
model: how many passed at the first attempt, how many moved up, their tokens and their time. It says
when there are too few builds to tell, and leaves out those that stopped before their first attempt.
Once five builds of a level are recorded and most of them moved
up, `wl lessons` proposes another model for it. It changes no setting.

## Choose a guide for each model

A guide tells the model how to do a step well. `wl` comes with one, `standard`, and every model reads it unless you
[choose another](#choose-the-guide-that-each-model-reads). Keep it to start with, also with a small model.

A shorter guide and a longer one were measured against it, with four tasks and checks that the model did not see. Neither did
better, so `wl` does not come with them:

| Guide | Model | Finished | Hidden checks | Tokens read |
| --- | --- | --- | --- | --- |
| Short, at most 50 lines | Small | 0 of 8 | 8 of 36 | 1.3M |
| `standard` | Small | 6 of 8 | 23 of 36 | 3.4M |
| Detailed, with worked examples | Large | 7 of 8 | 28 of 36 | 4.4M |
| `standard` | Large | 8 of 8 | 32 of 36 | 3.7M |

The short guide read less only because its runs stopped early. [The report](../../measure/guides/results.md) has every run and
what limits the result.

Write a guide of your own when your team builds in a way that the repository does not say. Start it with `extends: standard`, so it
adds to what was measured. Then compare a few tasks: `wl cost <slug>` names the guide of each step, with its tokens.

## Choose the guide that each model reads

A guide says how to plan, build, frame or research well. The steps of a skill are the same for every model, and the
guide does not have to be: a small model needs its context for the code, and a team has its own way of building.
Without any setting, every model reads `standard`, which comes with `wl`.

```sh
wl config set guides "local/*=short-own" --user
wl config set guides "hosted/*=payments"
wl guides
```

```text
standard   plan, build, frame, discover  comes with wl
payments   build                         .wholeloop/guides/payments, adds to standard
short-own  plan, build                   yours, in ~/.wholeloop/guides/short-own, replaces standard

hosted/*           reads payments   the repository settings
local/*            reads short-own  your settings
every other model  reads standard   the default
```

The first pattern that matches the model decides. The ones of the repository are tried before yours, so one that names
only some models leaves the rest to you. `*` stands for any text, and a client can go before a colon, as in
`opencode:local/*=short-own`. `--guide <name>` chooses the guide of one step, on its start or on `wl run`, and goes before both.

- The start of a step prints `Guide: <path> (<name>)`. The file is in the work folder, and `wl log` and `wl cost` show which guide was read.
- An unattended step knows its model. In a session, `wl` reads it from the records of the client. When they do not say it,
  only a pattern for every model applies, and the output says so.
- A correction or an answer keeps the guide that the step started with. A build that goes on with the model of another
  level reads the guide of that model.
- A build reads the shared guides and settings of the commit that it starts from, so a change cannot write its own guide.
- A guide cannot widen what a run may do. The checks, the limits of the policy and the approvals are the same with any of them.
- A guide that cannot be used stops the step before a model starts, and names the file. `wl doctor` lists it, and the factory
  takes no work until it is corrected.

[Write a guide](../extending/guide.md#the-files) for your team or for a small model.

<!-- navigation: npm run docs writes it -->

---

[← Recover after a crash](recover.md) · [All the pages](../README.md) · [Checks that the builder does not see →](reserved-checks.md)
