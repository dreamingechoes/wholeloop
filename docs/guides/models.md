<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Choose models**

# Choose models

> **In short.** Each kind of work can have its own client and its own model: a large one to plan, a small one to build,
> another one to review. `wl cost` says whether it was a good choice.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Choose one for each step](#choose-one-for-each-step)
- [Choose the model by how difficult the task is](#choose-the-model-by-how-difficult-the-task-is)
- [See whether it works](#see-whether-it-works)
- [Choose the guide that a model reads](#choose-the-guide-that-a-model-reads)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

You have more than one client or model, or one in your own computer, and you pay the best one for work that a smaller
one does well.

**Do not begin here.** Make ten changes with one model, so that you have something to compare with.

- The clients that you want to use, installed and signed in. `wl doctor` says which ones work.
- These settings are for work that `wl` starts by itself, with `wl run` and `wl factory`. In a session, the model is the
  one
  that you have open.

## Choose one for each step

A plan needs judgement. A build follows an approved spec, and `wl` checks its result. So a large model can plan and a
smaller one, for example on your own hardware, can build:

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

A model is used only with the client that it was chosen for. A run keeps the choice that it started with, and
`wl run <slug> --model <id>` changes it for one that stopped.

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

A build that fails its checks twice goes on with the model of the next level, with the attempts that are left.
`escalate off` keeps it where it started.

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
standard  plan, build, frame, discover, reserve, qa  comes with wl

every model  reads standard  the default
…
```

Keep it to start with, also for a small model. We measured a shorter guide and a longer one against it, and neither did
better: [the report](../../measure/guides/results.md) has every run.

[Write one of your own](../extending/guide.md) when your team builds in a way that the repository does not say, and
choose who reads it:

```sh
wl config set guides "local/*=payments" --user
```

A guide never changes what a run may do, nor its checks.

## Situations that you will meet

**The small model fails too much.** Look at which level it fails. Often it does well with the easy tasks and badly with
the normal ones: leave it only the first.

**You want two different models to look at each change.** Set only `review-client`. The one who reviews then does not
have the habits of the one who built.

**Your account reaches its limit in the middle of the day.** `wl config set factory-fallback codex,opencode:<model>`
says who goes on meanwhile.

**You have a model in your own computer.** Connect it to your client first, and give it here the name that the client
uses. Start with builds of easy tasks.

## Questions

**Which model should I use?** The one that you already have. `wl` is made so that its steps are short and clear, because
then a smaller one can do them too. Your own numbers say the rest.

**Does it change the model of my conversation?** No. There you choose, as always.

| When it says | Do this |
| --- | --- |
| `The … needs …, which is not on your PATH.` | Install that client, or choose another one for that step |
| `There is no guide named ….` | `wl guides` lists the ones that there are |
| `Only you have the guide …, so it would not work for anyone else.` | Put it in the repository, or add `--user` |

A model that the client does not know stops the run at its step, with the error of the client.

**Related:** [The settings of the models](../reference/settings/models.md) · [Know what a step costs](costs.md) ·
[Write a guide](../extending/guide.md)

<!-- navigation: npm run docs writes it -->

---

[← Recover after a crash](recover.md) · [All the pages](../pages.md) · [Review from several angles →](angles.md)
