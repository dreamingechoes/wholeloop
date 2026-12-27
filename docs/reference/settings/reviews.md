<!-- trail: npm run docs writes it -->
[wholeloop](../../../README.md) › [Documentation](../../README.md) › [Reference](../../pages.md#reference) › [Settings](../settings.md) › **Settings of the reviews**

# Settings of the reviews

Who looks at a plan and at a build, what they ask and how good it has to be.

**Who** says who can set each one. *This repository* is the team, or you in one repository. *Anyone* adds you in
all of yours, with `--user`. *Only you* is about you, and no repository can decide it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [The review of a build](#the-review-of-a-build)
- [The review of a plan](#the-review-of-a-plan)
- [The checks that a builder does not see](#the-checks-that-a-builder-does-not-see)
- [One question at a time](#one-question-at-a-time)
- [An example](#an-example)
<!-- end of the contents -->

## The review of a build

| Setting | What it decides | Takes | Default | Who |
| --- | --- | --- | --- | --- |
| `run-review` | Whether another model [reviews a build with nobody there](../../guides/angles.md#with-nobody-there): one reader, or one for each question | `on`, `off` or `angles` | `off` | Anyone |
| `review-angles` | The [questions of a review](../../guides/angles.md#review-a-change-once). Yours are added to the ones of the team | Names with commas, 8 at most, as in `correctness,security` | `correctness,security,guidelines,tests` | Anyone |
| `review-minimum` | The score, up to 10, that every question needs [before the commit](../../guides/angles.md#hold-a-build-back-until-it-is-good-enough). The highest one counts | A number, as in `8`, or `none` | `none` | Anyone |
| `review-rounds` | How many times that review runs before it stops for you | A whole number, as in `4` | `3` | Anyone |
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

## An example

Every build needs an 8 in each question, and a 9 in the one of security:

```sh
wl config set review-minimum 8 --shared
wl config set review.security.minimum 9 --shared
```

`wl review angles` lists the questions, with who answers each one.

<!-- navigation: npm run docs writes it -->

---

[← Settings of the checks](checks.md) · [All the pages](../../pages.md) · [Settings of the models →](models.md)
