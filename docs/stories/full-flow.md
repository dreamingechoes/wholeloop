<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Stories](../pages.md#stories) › **A change through the full flow**

# A change through the full flow

> **In short.** One small change goes through every phase: plan, build, quality assurance, review and pull request. A
> criterion that its own test called good comes back, and you see who found it and how. You decide twice.

It is the project of the other stories, a module that writes the date of an invoice. Everything that `wl` prints here
comes from running it, with a small program in the place of the models. So the numbers are not real, and yours will be
others.

<!-- contents: npm run docs writes them -->
## Table of contents

- [Who will work](#who-will-work)
- [What she keeps for herself](#what-she-keeps-for-herself)
- [The plan, and three who question it](#the-plan-and-three-who-question-it)
- [The build, and a criterion that comes back](#the-build-and-a-criterion-that-comes-back)
- [The result](#the-result)
- [Was it worth it?](#was-it-worth-it)
<!-- end of the contents -->

## Who will work

Ada writes invoices for other people, and a wrong date costs her a call. For this change she prefers the full flow. First
she looks at what that means:

```sh
wl config set flow full --user
```

```text
$ wl flow
…
Phase     Who                         Max  What sends it back  Setting (origin)
Research  1 per source                2    Source missing      research-angles=on (flow)
Plan      Writer, 3 angles + refuter  3    Below 8 (2 rounds)  plan-minimum=8 (flow)
Build     Builder                     1    Failed checks       verify=standard (default)
QA        3 readers                   3    Failure (4 rounds)  qa=on (flow)
Review    4 angles + refuter          4    Below 8 (3 rounds)  review-minimum=8 (flow)
The same model writes and reads in Plan, QA and Review.
```

The last line is a hint and not an error. Somebody else sees other things, so
[she could choose another model](../guides/models.md) for the readers. Nothing has been spent yet.

## What she keeps for herself

A run without her needs limits and [walls](../guides/isolation.md), and her turns already have an environment. This is the smallest [policy](../guides/policy.md): the plan and the result stay hers, and
the work ends at a draft.

```text
$ wl policy grant --until draft --tokens 60000,120000
It ends at draft after your spec approval and your result approval, on 2026-12-14. Points: none.
…
For each change: 3 attempts, 300 changed lines, 60000 output tokens and 3600s.
…
```

She gives more tokens than usual. The readers of the full flow need them, and the usual limit would stop the change half
way.

## The plan, and three who question it

```sh
wl plan start name-the-month --type fix "Name the month of an invoice"
wl run name-the-month
```

One model writes the spec. Then three readers look for what is wrong in it: whether its criteria can be checked, whether
its facts are true and whether it does too much. They find nothing, and the run stops for her:

```markdown
## Acceptance criteria
- [ ] The month has its name — checked by test "the month has its name"
- [ ] An invoice without a date says “No date” — checked by test "a missing date says so"
```

> **Ada decides.** It is what she wants, and she writes `wl plan approve name-the-month`.

## The build, and a criterion that comes back

She starts it again and goes for a coffee. When she is back, it has stopped for her second decision, and this is what
happened meanwhile:

```text
$ wl run name-the-month
name-the-month: planned.
Recorded work
Plan 1  plan checked  1400 tokens
…
Build 1  checks recorded  1400 tokens
…
QA 1  sent back by reader-1, reader-2, reader-3 at dates.js:5:1  7200 tokens
…
Build 2  checks recorded  2800 tokens
…
QA 2  passed  3600 tokens
…
Review 1  passed  5600 tokens
…
```

The first build had passed its checks. It looked finished, and its own test agreed. **So why did it come back?** The log
has the case:

```text
$ wl log name-the-month
…
  10:24  Review round 1 did not pass
           1. dates.js:5:1 An invoice without a date says “No date”
           Command: shown=$(node -p "require('./dates.js')('')"); echo "It shows: $shown"; test "$shown" = "No date"
           Output (exit 1): It shows: undefined undefined 0 (important, reader-1, reader-2, reader-3)
…
```

The test tried a date that is missing. The readers, who only had the plan and the change, tried one that is there and is
empty. It is a mistake about the request and not about the code, so the model that wrote the test could not see it.

```mermaid
flowchart TB
  build(Build it):::make --> check[wl runs the checks]
  check -- failed --> build
  check -- passed --> read(Three readers ask if it is what was asked):::make
  read -- not met, with a command --> repeat[wl runs the command]
  repeat -- it fails --> judge(Another reader asks if the plan requires it):::make
  judge -- it does --> build
  read -- met --> review(Four readers review the code):::make
  review -- 8 or more --> you{{Ada looks at it}}
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef make fill:#ede9fe,stroke:#6d28d9,color:#2a1065
```

Three things keep this from becoming a discussion without an end:

- **A reader has to show it.** `wl` ran the command on a clean copy, and it failed there too.
- **Another reader asks whether the plan requires it.** A case that asks for more is a notice, and sends nothing back.
- **There is a limit.** After four rounds, or one that solves nothing, the work waits for a person.

The second build received the case and its output. It corrected the code and added a test, and `wl` ran the same command
again before the readers came back.

## The result

```text
$ wl build finish name-the-month
…
Criteria:
  ✓ The month has its name: test "the month has its name" passed in test; test "the month has its
    name" fails without the change, passes with it
  ✓ An invoice without a date says “No date”: test "a missing date says so" passed in test; test "a
    missing date says so" fails without the change, passes with it
…
Ready to commit once the person approves: wl build commit name-the-month --message "<subject>"
…
```

> **Ada decides.** She reads ten lines of code, tries an empty date herself and accepts it.

```text
$ wl build commit name-the-month --message "fix(dates): name the month"
Committed 9f2c41b on fix/name-the-month. Open a pull request with wl pr name-the-month.
$ wl pr name-the-month
Opened a draft pull request: https://github.com/example/dates/pull/1
```

The draft has each criterion with its answer, the rounds, who read in each one and what sent the work back. Whoever
reviews it does not have to ask.

## Was it worth it?

This time, yes: somebody would have received an invoice with *undefined undefined 0* in it. Another day the readers find
nothing, and you have paid for them. We do not know how often each thing happens, and
[we say what we have measured](../reference/measurements.md).

| You want | Do this |
| --- | --- |
| To ask only whether a change does what was asked | `/wl-qa <change>`, without the rest of the flow |
| The whole flow, but only for one change | `wl run --idea "<text>" --type fix --flow full`, which starts it from an idea |
| No stop for the plan, or for the result | [A policy](../guides/policy.md) that decides them |
| Other readers, or fewer | [The settings of the reviews](../reference/settings/reviews.md) |

**To go on:** [Check acceptance criteria](../steps/qa.md) · [Review from several angles](../guides/angles.md) ·
[Run one change from a terminal](../guides/run-alone.md)

<!-- navigation: npm run docs writes it -->

---

[← Your first change](first-change.md) · [All the pages](../pages.md) · [A large idea →](large-idea.md)
