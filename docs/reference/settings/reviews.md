<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Settings](../settings.md) › **Settings of the reviews**

# Settings of the reviews

Who looks at a plan and at a build, what they ask and how good it has to be.

**Who** says who can set each one. *This repository* is the team, or you in one repository. *Anyone* adds you in
all of yours, with `--user`. *Only you* is about you, and no repository can decide it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Choose a flow](#choose-a-flow)
- [Which settings win](#which-settings-win)
- [The review of a build](#the-review-of-a-build)
- [The review of a plan](#the-review-of-a-plan)
- [The checks that a builder does not see](#the-checks-that-a-builder-does-not-see)
- [One question at a time](#one-question-at-a-time)
- [Examples](#examples)
<!-- end of the contents -->

## Choose a flow

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `flow` | Which defaults fill gaps in the settings of research and review | `light` or `full` | `light` | Anyone |

Run [`wl flow`](../commands/flow.md) to see the choices here. With `light`, or without this setting,
each step uses its usual defaults. `wl config set flow full` supplies four defaults:

- `research-angles on` asks one reader per source, up to `research-parallel` at once.
- `plan-minimum 8` holds the spec for review from three angles by default.
- `qa on` checks the whole change against its acceptance criteria after the project checks.
- `review-minimum 8` holds the commit for review from four angles by default.

The extra readers can cost several times more. Project checks, approvals and policy limits still apply.
A policy that cannot cover a phase stops the run. Changing back to `light` removes the four defaults.
A question records its flow when research starts. A change records its own when its plan
starts, even when the default is `light`. Choose `full` before starting research if you want
parallel readers. Starting a change from an idea goes straight to planning.

A choice with [wl run](../commands/run.md) wins over the flow in any settings file for that
change. Resuming it in another session or in the factory keeps the choice. The plan fixes its
minimum at the start. The build reads the other settings when it starts, using the saved flow
for defaults. Older changes without a recorded flow continue to read the settings as before.

Use `wl config show` to see which values come from `flow`.

## Which settings win

An explicit value in any layer wins over a default supplied by `flow`. For example, if the team
sets `flow full`, you can still set `wl config set plan-minimum none --user` to skip the plan
minimum. The same applies to `review-minimum none` and `qa off`.

To require a minimum for everyone, set the minimum itself in the shared file. For example,
`wl config set plan-minimum 9 --shared` requires at least 9 even if you chose `none` or 8.
When both sides set a score, the higher score wins.

## The review of a build

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `run-review` | Whether another model [reviews a build of `wl run` or of the factory](../../guides/angles.md#in-a-terminal-or-as-a-factory): one reader, or one for each question | `on`, `off` or `angles` | `off` | Anyone |
| `review-angles` | The [questions of a review](../../guides/angles.md#review-a-change-once). Yours are added to the ones of the team | Names with commas, 8 at most, as in `correctness,security` | `correctness,security,guidelines,tests` | Anyone |
| `review-minimum` | The score, up to 10, that every question needs [before the commit](../../guides/angles.md#hold-a-build-back-until-it-is-good-enough). The highest one counts | A number, as in `8`, or `none` | `none` | Anyone |
| `review-rounds` | How many times that review runs before it stops for you | A whole number, as in `4` | `3` | Anyone |
| `qa` | Run [QA](../../steps/qa.md) after the checks and before review | `off`, `on` or `each` | `off` | Anyone |
| `qa-rounds` | Rounds of QA across all corrections before the person decides | A whole number from `1` | `4` | Anyone |
| `reader-fallback` | Other readers to try, in order, when one reaches its limit or loses its sign-in | Client ids separated by commas, as in `second,third:provider/model` | Unset | Anyone |
| `qa-readers` | Independent readers of the whole change in [QA](../../steps/qa.md) | From `1` to `8` | `3` | Anyone |
| `review-parallel` | How many readers work at the same time | From `1` to `8` | `4` | Anyone |

## The review of a plan

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `plan-angles` | The [questions about a spec](../../guides/angles.md#review-a-spec). Yours are added to the ones of the team | Names with commas, as in `criteria,scope` | `criteria,scope,facts` | Anyone |
| `plan-minimum` | The score that every question needs before the spec is approved. The highest one counts | A number, as in `8`, or `none` | `none` | Anyone |
| `plan-rounds` | How many times that review runs before it stops for you | A whole number, as in `3` | `2` | Anyone |

## The checks that a builder does not see

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `reserved-limit` | How many [reserved checks](../../guides/reserved-checks.md#write-them) a model writes for a change at most | From `1` to `10` | `3` | Anyone |
| `reserved-for` | The difficulties of a task that get them | `easy`, `normal` and `hard`, with commas | `easy,normal,hard` | Anyone |
| `reserved-rounds` | How many times one sends a change back before the build stops for you | A whole number, as in `3` | `2` | Anyone |

## One question at a time

A question can have its own client, model and score. `<angle>` is its name:

| Setting | What it decides | Takes |
| --- | --- | --- |
| `review.<angle>.client`, `review.<angle>.model` | Who answers that question about a build | As in `review.security.model` |
| `review.<angle>.minimum` | Its score, when it is not `review-minimum` | A number, as in `9` |
| `plan.<angle>.client`, `plan.<angle>.model` | Who answers that question about a plan | As in `plan.facts.model` |
| `plan.<angle>.minimum` | Its score, when it is not `plan-minimum` | A number, as in `9` |

## Examples

### Nothing is committed until other readers agree

```sh
wl config set review-minimum 8 --shared
wl config set review.security.minimum 9 --shared
```

When the checks pass, four readers look at the change. If one of them gives less than an 8, or less than a 9 in
security, the builder gets what they found and corrects it. After three rounds it stops for you.

### Your team always looks at the same thing

```sh
wl config set review-angles correctness,security,payments --shared
```

`payments` is [a question of yours](../../extending/angle.md), written in the repository. It gets its own reader and its
own score.

### You want to read better plans

```sh
wl config set plan-minimum 8 --user
```

Other readers look for criteria that can be understood in two ways, before the plan reaches you. You read it later, and
it needs fewer corrections.

### A reader reached its limit

List the clients you trust with the same material, in the order you want them tried:

```sh
wl config set reader-fallback second,third:provider/model --user
```

Replace `second` and `third` with installed client ids. Each entry can have a model after a
colon. A client on its own uses its default model. The first list found in the repository
or your settings wins as a whole. A source, question or phase still chooses the first reader.

A replacement gets a turn only when the previous client reports an account limit or a lost
sign-in. It has the same permissions, checkout rules and remaining allowance as the reading.
A wrong answer, a timeout and an unavailable service follow the normal rules. Each client
gets one place for this reading. A missing list leaves existing runs with their usual choice.

This applies to research sources, plan and review angles, acceptance and the second look at
reserved checks. The build always keeps its own choice. The alternatives for new factory
tasks have [their own setting](factory.md).

When a reader changes, the run names both choices. `wl cost` charges each turn to the client
that ran it and says who was meant to read. The pull request lists replacements for that change.
The reader of a research source needs its own access to the source.

### The reviews take too long

```sh
wl config set review-rounds 1 --user
```

There is one round. What is open after it waits for you, and is not corrected and read again.

`wl review angles` lists the questions, with who answers each one.

<!-- navigation: npm run docs writes it -->

---

[← Settings of the checks](checks.md) · [All the pages](../../pages.md) · [Settings of the models →](models.md)
