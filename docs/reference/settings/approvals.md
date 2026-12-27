<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Settings](../settings.md) › **Settings of approvals and budgets**

# Settings of approvals and budgets

What stops for you, how far `wl` goes by itself and how much each step can spend.

**Who** says who can set each one. *This repository* is the team, or you in one repository. *Anyone* adds you in
all of yours, with `--user`. *Only you* is about you, and no repository can decide it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [What stops for you](#what-stops-for-you)
- [How much each step can do](#how-much-each-step-can-do)
- [Examples](#examples)
<!-- end of the contents -->

## What stops for you

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `approvals` | How often a change stops for you. Below is what each level does | `spec-and-result`, `spec` or `none` | `spec-and-result` | This repository |
| `chain` | Whether the work goes on by itself between two decisions, in the same turn | `on` or `off` | `on` | This repository |
| `decision-against` | Whether you hear [the case against a decision](../decisions.md#hear-the-other-side-first) before you take it | `on` or `off` | `off` | Anyone |
| `policy-person` | What stays with a person [whatever a policy says](../factory.md#what-a-merge-needs). Every layer counts | `merge`, `release`, `expose` and `learn`, with commas, or `none` | `none` | Anyone |
| `policy-rehearsal` | Whether a grant that goes further than a draft needs [a trial first](../../guides/policy.md#try-it). Every layer counts | `offer` or `require` | `offer` | Anyone |
| `agent-programs` | Programs whose commands [are never your decision](../decisions.md#where-you-can-decide), besides the clients. Only you can take one off | Names with commas, as in `my-runner`, or `none` | `none` | Only you |

| Level | You approve | The work goes on alone until |
| --- | --- | --- |
| `spec-and-result` | The spec, and the result before its commit | Each of the two |
| `spec` | The spec | The pull request, when the checks and the criteria pass |
| `none` | Nothing | The pull request, always as a draft |

The merge and the decision after a release are never part of a level. Only [a policy](../../guides/policy.md) can
take them.

## How much each step can do

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `limit` | How many attempts at the checks a build has | A whole number, as in `5` | `3` | This repository |
| `verify` | How far the model looks at your criteria before it hands over: not at all, running the project, or also in a browser | `criteria`, `standard` or `thorough` | `standard` | This repository |
| `research-budget` | The output tokens of a brief | `30000` or `30k` | `30000` | This repository |
| `plan-budget` | The output tokens of a plan, with its questions | `10000` or `10k` | `10000` | This repository |
| `prd-budget` | The output tokens of the PRD of an initiative | `25000` or `25k` | `25000` | This repository |

## Examples

### You want to say yes only once

```sh
wl config set approvals spec
```

You approve the plan and close the laptop. When you come back, the draft pull request is there: what passed the checks
was committed without asking you again. Without this setting, the build waits for you before its commit.

### Your changes need more than three attempts

```sh
wl config set limit 5
```

A build that fails goes on two more times before it stops. Look first at why it fails: a plan that asks for something
impossible fails five times too.

### You like to stop after each step

```sh
wl config set chain off
```

After you decide to solve a problem, the model says how to plan it, and does not start by itself. After a merge, it does
not begin the next part.

### You are easily convinced

```sh
wl config set decision-against on --user
```

Before you decide to keep a change or to solve a problem, you read the best case against it. It takes a minute more in
each decision.

`wl config show` names the file that decides each one.

<!-- navigation: npm run docs writes it -->

---

[← Settings](../settings.md) · [All the pages](../../pages.md) · [Settings of research, plans and goals →](plans.md)
