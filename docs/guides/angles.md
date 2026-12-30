<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Guides](../pages.md#guides) › **Review from several angles**

# Review from several angles

> **In short.** Instead of one reader, a change has several. Each one answers a single question, such as whether it is
> safe, and gives a score that `wl` counts. You can say which score a change needs before it is committed.

<!-- contents: npm run docs writes them -->
## Table of contents

- [When you want it](#when-you-want-it)
- [Review a change once](#review-a-change-once)
- [Hold a build back until it is good enough](#hold-a-build-back-until-it-is-good-enough)
- [Review a spec](#review-a-spec)
- [In a terminal, or as a factory](#in-a-terminal-or-as-a-factory)
- [Situations that you will meet](#situations-that-you-will-meet)
- [Questions](#questions)
<!-- end of the contents -->

## When you want it

A single reader who looks for everything finds the first thing and relaxes. Somebody who only asks *can this leak data?*
goes on until there is an answer.

**Use it** for money, for permissions, for data, and for anything that no person will read before its merge. **Do not
use it** for the text of a button.

- One reader is enough for many small changes, with [the review of a session](../steps/review.md).
- Several cost more. In [our measurement](../reference/reviews.md#what-it-costs), four angles used almost four times the
  tokens of one reader.

## Review a change once

```text
$ wl review run clear-dates
Review of clear-dates, round 1 of 3 (minimum 8, set by you)
                round 1
  correctness         8
  security           10
  guidelines         10
  tests              10
1. important, correctness: dates.js:6
   A day that is empty becomes “NaN undefined NaN”
Not counted: 1 refuted. wl review show clear-dates lists them.
Passed on the files that passed the checks.
…
```

Each reader has one question: correctness, security, guidelines or tests. They work at the same time and only read. Then
a second reader tries to refute what is serious or important, and here it refuted one. An angle starts at 10, and `wl`
takes 5 for each serious problem and 2 for each important one. [How a review is scored](../reference/reviews.md) has the
details.

It takes a change, a branch or a pull request, and publishes nothing.

| You want to | Use |
| --- | --- |
| See the questions, and who answers each one | `wl review angles` |
| Choose others for one review | `--angles security,performance` |
| Choose others for all of them | `wl config set review-angles correctness,security` |
| Have another model for one | `wl config set review.security.model example-large --user` |
| Ask something that only your team asks | [Write an angle](../extending/angle.md) |
| See also what does not count, and why | `wl review show <target>` |

## Hold a build back until it is good enough

A review is advice until you set a minimum:

```sh
wl config set review-minimum 8 --user
```

```mermaid
flowchart LR
  build(Build):::make --> check[wl runs the checks]
  check --> review(Reviewers read it):::make
  review --> count[wl counts the scores]
  count -- below the minimum --> build
  count -- every angle reaches it --> commit[wl commits]
  count -- no rounds left --> you{{You decide}}
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef make fill:#ede9fe,stroke:#6d28d9,color:#2a1065
```

The build corrects each finding, or says why the code is right with `wl build answer`. The checks run again, and the
reviewers look at what changed. Your [approvals](../reference/settings/approvals.md) stay as they are: with
`spec-and-result`, you see the change after its review.

When the rounds end, the work waits for you. `wl review show <slug>` has what is open:

| You want to | Command |
| --- | --- |
| Give it more rounds | `wl build start <slug> --review-rounds 5`, where 5 is how many it has in all, with the ones of before |
| Take it with what is open | `wl review accept <slug> --note "<why>"` |
| Leave it | `wl drop <slug> "<why>"` |

After the first two, go on with `wl run <slug>`, or with `/wl-build <slug>` in your client. Only you can accept, and the
pull request shows what was open with your reason.

With `qa on` or `qa each`, [QA](../steps/qa.md) gets the change first. The built-in correctness
question follows hidden errors and the tests question checks reliability. A team question keeps
its own words. When two questions name the same line, the build gets one finding with both names.
Each question keeps its own score.

## Review a spec

A build does exactly what its spec says, so a mistake there reaches the pull request. Three readers can look at the text
before you approve it:

```text
$ wl plan review clear-dates
  criteria   8   1 important
  scope     10
  facts     10
1. important, criteria: spec.md:14
   “Easy to read” does not say what somebody has to see
…
Next: correct what is right in these findings, run wl plan check clear-dates and ask the person to
approve it. A review is advice here.
…
```

With `plan-minimum`, the spec cannot be approved until that exact text reaches it. The agent corrects what is right.
When only you can decide something, `wl` writes it under Open questions, and the agent never answers it to raise the
score. To take a spec with what is open, use `wl plan approve <slug> --accept "<why>"`.

## In a terminal, or as a factory

With a minimum, `wl run` and the [factory](factory.md) go round by themselves, for the plan and for the build. Each
correction is an attempt of the [policy](policy.md), and every turn counts towards its limits. A build that does not get
there is parked with its findings, and the factory goes on with the next task.

Without a minimum, a run can still have its build read once, as advice, before the draft opens:

| `run-review` | What happens |
| --- | --- |
| `off` | Nothing. This is the default |
| `on` | One reader. The build corrects or answers what it found, and it looks once more |
| `angles` | The same with one reader for each question |

A model or a policy can never lower a minimum or accept what is open.

## Situations that you will meet

**It always finds something small and never ends.** Something minor does not lower the score. If a question is never
satisfied, read its findings: perhaps the rule that it follows is not one that you want.

**Two readers say the opposite.** The build has to answer both, and says why it chose one. If you know which one is
right, write it in the rules of the repository, and both will read it.

**A finding is wrong.** The build answers it with a reason, and another reader looks at that reason. If they insist, you
decide: `wl review accept` takes the change as it is, with your words.

**You only want this once.** `wl review run <slug>` does it for one change, whatever your settings say.

## Questions

**Is a 10 a promise that there are no problems?** No. It says that this reader, with this question, found none.

**Can the model that builds give itself a good score?** No. The readers only read, they are other sessions, and `wl`
counts. You can also give them [another model](models.md).

| When it says | Do this |
| --- | --- |
| `The review of … already used …` | Its rounds are over. Choose one of [the three ways](#hold-a-build-back-until-it-is-good-enough) |
| `The files of … are not the ones that were reviewed.` | Run the checks and the review again, and then accept |
| `The … needs …, which is not on your PATH.` | Install that client, or choose another one for that angle |
| `The plan of … has not passed its check as it is now.` | Run `wl plan check <slug>`, then review it |
| `The review of … asks the angles that its build started with.` | Leave out `--angles`. A build cannot change its own questions |

**Related:** [Review a change](../steps/review.md) · [How a review is scored](../reference/reviews.md) ·
[Write an angle](../extending/angle.md) · [Its settings](../reference/settings/reviews.md)

<!-- navigation: npm run docs writes it -->

---

[← Choose models](models.md) · [All the pages](../pages.md) · [Checks that the builder does not see →](reserved-checks.md)
