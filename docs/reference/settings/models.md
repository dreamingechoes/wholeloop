<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Settings](../settings.md) › **Settings of the models**

# Settings of the models

Which client and which model do each part of the work, and which guide they read.

**Who** says who can set each one. *This repository* is the team, or you in one repository. *Anyone* adds you in
all of yours, with `--user`. *Only you* is about you, and no repository can decide it.

In a session, the model is the one that you chose in your client. These settings are for what `wl` starts by
itself: `wl run`, the factory, readers and reviewers. Unset, a more general setting decides, and in the end the
client of the session.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Build](#build)
- [Read and review](#read-and-review)
- [What they read](#what-they-read)
- [More precise ones](#more-precise-ones)
- [Examples](#examples)
<!-- end of the contents -->

## Build

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `run-client` | Every step of `wl run` and of the factory | A client, as in `codex` | Unset | Anyone |
| `run-model` | Every step of `wl run` and of the factory | A model, as in `provider/model` | Unset | Anyone |
| `plan-client` | Its plans, instead of the one of the run | A client, as in `codex` | Unset | Anyone |
| `plan-model` | Its plans, instead of the one of the run | A model, as in `provider/model` | Unset | Anyone |
| `build-client` | Its builds, instead of the one of the run | A client, as in `codex` | Unset | Anyone |
| `build-model` | Its builds, instead of the one of the run | A model, as in `provider/model` | Unset | Anyone |
| `build-easy-client` | The builds of [easy tasks](../../guides/models.md#choose-the-model-by-how-difficult-the-task-is) | A client, as in `codex` | Unset | Anyone |
| `build-easy-model` | The builds of [easy tasks](../../guides/models.md#choose-the-model-by-how-difficult-the-task-is) | A model, as in `provider/model` | Unset | Anyone |
| `build-hard-client` | The builds of hard tasks | A client, as in `codex` | Unset | Anyone |
| `build-hard-model` | The builds of hard tasks | A model, as in `provider/model` | Unset | Anyone |
| `escalate` | Whether a build that fails twice goes on with the model of the next level | `on` or `off` | `on` | Anyone |

## Read and review

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `review-client` | Reviews, and the check of a brief | A client, as in `codex` | Unset | Anyone |
| `review-model` | Reviews, and the check of a brief | A model, as in `provider/model` | Unset | Anyone |
| `review-refute-client` | The second look at what a review found | A client, as in `codex` | Unset | Anyone |
| `review-refute-model` | The second look at what a review found | A model, as in `provider/model` | Unset | Anyone |
| `research-client` | The readers of a research | A client, as in `codex` | Unset | Anyone |
| `research-model` | The readers of a research | A model, as in `provider/model` | Unset | Anyone |
| `reserve-client` | Who writes [reserved checks](../../guides/reserved-checks.md#write-them). Once one of the two is set, `wl run` and the factory have them | A client, as in `codex` | Unset | Anyone |
| `reserve-model` | Who writes [reserved checks](../../guides/reserved-checks.md#write-them). Once one of the two is set, `wl run` and the factory have them | A model, as in `provider/model` | Unset | Anyone |
| `qa-client` | The acceptance readers | An installed client, as in `codex` | Unset | Anyone |
| `qa-model` | The acceptance readers | A model, as in `provider/model` | Unset | Anyone |
| `qa-tests-client` | The reader of changed tests | An installed client, as in `codex` | Unset | Anyone |
| `qa-tests-model` | The reader of changed tests | A model, as in `provider/model` | Unset | Anyone |
| `qa-refute-client` | The second look at a demonstrated failure | An installed client, as in `codex` | Unset | Anyone |
| `qa-refute-model` | The second look at a demonstrated failure | A model, as in `provider/model` | Unset | Anyone |
| `against-client` | The case against a decision | A client, as in `codex` | Unset | Anyone |
| `against-model` | The case against a decision | A model, as in `provider/model` | Unset | Anyone |

## What they read

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `guides` | [The guide that each model reads](../../guides/models.md#choose-the-guide-that-a-model-reads). The ones of the repository are tried first | Patterns with commas, as in `local/*=short-own,*=payments` | Unset | Anyone |

## More precise ones

| Setting | What it decides | Takes |
| --- | --- | --- |
| `research.<angle>.client`, `research.<angle>.model` | Who reads one source in a research | As in `research.usage.model` |
| `client.<id>` | The module of [a client of your own](../../extending/client.md). Only you can set it | A file, as in `./my-client.mjs` |

For a research angle named `usage`, set `research.usage.client` and `research.usage.model`.
Use the name of the angle even when its source has a different name. The command line wins,
then the settings of that angle in the repository, then your settings for that angle, then
the file of the standing question, then `research-client` and `research-model`. Both readings
use the same choice. A model belongs to its client, so changing clients drops a model chosen
for another one.

The ones of a single question of a review are in [the settings of the reviews](reviews.md#one-question-at-a-time).

## Examples

### Not every task needs your best model

```sh
wl config set build-easy-model provider/small --user
wl config set build-hard-model provider/large --user
```

`wl` says how difficult each task is before it starts, and why. A small correction goes to the small model. If a build
fails twice, it goes on with the model of the next level, unless `escalate` is off.

### The one who reviews should not be the one who writes

```sh
wl config set review-client codex --user
```

Your builds are the same, and their reviews are made by another client. Two models rarely miss the same thing.

### You have a plan with two clients

```sh
wl config set run-client opencode --user
wl config set plan-client claude --user
```

What goes on without you is planned by one and built by the other. In a conversation nothing changes: there it is always
the client where you are.

`wl config show` says which client and model each step would use, and which file decides it.

<!-- navigation: npm run docs writes it -->

---

[← Settings of the reviews](reviews.md) · [All the pages](../../pages.md) · [Settings of the factory →](factory.md)
