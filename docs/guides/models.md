<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Choose models**

# Choose models

You will have each step done by the model that suits it, and know from your own numbers whether it was a good choice.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Before you start](#before-you-start)
- [Choose one for each step](#choose-one-for-each-step)
- [Choose the model by how difficult the task is](#choose-the-model-by-how-difficult-the-task-is)
- [See whether it works](#see-whether-it-works)
- [Choose the guide that a model reads](#choose-the-guide-that-a-model-reads)
- [What can go wrong](#what-can-go-wrong)
- [Next](#next)
<!-- end of the contents -->

## Before you start

- The clients that you want to use, installed and signed in. `wl doctor` says which ones work.
- These settings are for work that `wl` starts by itself, with `wl run` and `wl factory`. In a session, the model is the one
  that you have open.

## Choose one for each step

A plan needs judgement. A build follows an approved spec, and `wl` checks its result. So a large model can plan and a smaller
one, for example on your own hardware, can build:

```sh
wl config set run-client opencode --user
wl config set plan-model example/large --user
wl config set build-model local/small --user
wl config set review-model example/other --user
```

`wl config show` says what each step would use. The first of these that has a value decides:

1. `--client` and `--model` of the command.
2. The settings of the step, such as `plan-model`.
3. `run-client` and `run-model`.
4. The client that you are in, with its own default.

A model is used only with the client that it was chosen for. A run keeps the choice that it started with, and `wl run <slug>
--model <id>` changes it for one that stopped.

## Choose the model by how difficult the task is

```sh
wl config set build-easy-model local/small --user
wl config set build-model example/medium --user
wl config set build-hard-client claude --user
wl config set build-hard-model example/large --user
```

| Level | What it means |
| --- | --- |
| `easy` | One known place to change, a pattern that exists, and criteria that a test proves |
| `normal` | The rest |
| `hard` | Several parts that must agree, data that changes shape, concurrency, security or money |

The plan proposes the level and says why, and you see it before you approve. To change it, write another one at the top
of the spec, as in `difficulty: hard`.

A build that fails its checks twice goes on with the model of the next level, with the attempts that are left. `escalate off`
keeps it where it started.

## See whether it works

```text
$ wl cost --by difficulty
Headless builds by the difficulty of their task:
normal  local-model with its default model  1 build  1 passed at the first attempt  0 moved up  4.2k
                                            output tokens  40s
Too little evidence, with fewer than 5 builds: normal with local-model with its default model.
```

After five builds of a level, `wl lessons` proposes another model when most of them had to move up.

## Choose the guide that a model reads

A guide says how to do a step well. `wl` comes with one, `standard`, and every model reads it:

```text
$ wl guides
standard  plan, build, frame, discover, reserve  comes with wl

every model  reads standard  the default
…
```

Keep it to start with, also for a small model. We measured a shorter guide and a longer one against it, and neither did
better: [the report](../../measure/guides/results.md) has every run.

[Write one of your own](../extending/guide.md) when your team builds in a way that the repository does not say, and choose who
reads it:

```sh
wl config set guides "local/*=payments" --user
```

A guide never changes what a run may do, nor its checks.

## What can go wrong

| Message | What to do |
| --- | --- |
| `The … needs …, which is not on your PATH.` | Install that client, or choose another one for that step |
| `There is no guide named ….` | `wl guides` lists the ones that there are |
| `Only you have the guide …, so it would not work for anyone else.` | Put it in the repository, or add `--user` |

A model that the client does not know stops the run at its step, with the error of the client.

## Next

- [Know what a step costs](costs.md)
- [The settings of the models](../reference/settings/models.md)

<!-- navigation: npm run docs writes it -->

---

[← Recover after a crash](recover.md) · [All the pages](../pages.md) · [Review from several angles →](angles.md)
