<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **How a review is scored**

# How a review is scored

What each question looks for, how a score is counted, and what a round reads.

<!-- contents: npm run docs writes them -->
## Table of contents

- [The questions](#the-questions)
- [The score](#the-score)
- [The rounds](#the-rounds)
- [What it costs](#what-it-costs)
<!-- end of the contents -->

## The questions

| About a change | What it asks |
| --- | --- |
| `correctness` | Does it do what the spec says, also for inputs that no test tries, and nothing else? |
| `security` | Can data from outside reach something without being checked? Does it show or keep what it should not? |
| `guidelines` | Does it follow the written rules, and the way the repository already solves the same problem? |
| `tests` | Would each new or changed test fail if the behaviour were wrong? |
| `performance` | Does it repeat for each item what could be done once? |
| `simplicity` | Does it write again something that exists, or leave code that nobody uses? |

The first four are the default.

| About a spec | What it asks |
| --- | --- |
| `criteria` | Can each criterion fail, do they agree, and would something that nobody wants pass them all? |
| `scope` | Does the text cover what was asked, and only that, with no decision taken in silence? |
| `facts` | Is what it says about today true in the code, and what else uses what it changes? |

[Write an angle](../extending/angle.md) adds one of yours.

## The score

Each angle starts at 10. `wl` counts, and never the model:

| Level | What it means | It takes |
| --- | --- | --- |
| `serious` | A wrong result, a broken contract, a security problem or lost data | 5 |
| `important` | It should be corrected before the merge | 2 |
| `minor` | The rest | 0 |

- **A second reviewer tries to refute** what is serious or important. It falls only with a reason, and stays when nobody
  can tell.
- **The scores are not added up**, so a good one cannot hide a bad one.
- **A finding in a line that the change does not touch** counts only when it says how the change makes it a problem.
- **An angle that did not answer** is asked once more. Then the review is incomplete, and the same command asks only
  what is missing.
- **A reviewer only reads.** It works in a checkout of its own. If a file changes there, the review does not count.

A 10 means that nobody confirmed a serious or important problem. It does not mean that there is none.

QA runs between the project checks and the code review when `qa` is `on` or `each`.
With that setting, a correction from either phase requires fresh checks and a new reading of
all criteria. A finding at the same file and line keeps all its angles and counts in each score.
The [QA round limit](../steps/qa.md) covers the whole change.

## The rounds

With a [minimum](../guides/angles.md#hold-a-build-back-until-it-is-good-enough), a build is reviewed until each angle
reaches it:

| Round | What it reads |
| --- | --- |
| The first | Everything. The build receives all the findings at once |
| The next ones | The findings, the answers and what changed since then |

- **Something important in a part that was already read** is kept as found late and holds nothing back, unless it says how
  the correction caused it. Something serious always counts.
- **An angle that already reached its minimum** waits while another has something open. Then it reads all that changed.
- **The answer to a finding** is judged by the second reviewer, and never by the build that wrote it.
- **The rounds end** at `review-rounds`, or after one that closed no finding.
- **A follow-up of the pull request** needs its own review. Bringing the base in needs one only when it touches the files
  of the change.

A build keeps the angles and the minimum that it started with. When the repository and you both set a minimum, the higher
one counts. The pull request shows the last scores, who reviewed, what was refuted and what is left.

## What it costs

In a measurement with eight small builds and one model, one reviewer and four angles found the same six seeded defects, and
the angles used almost four times the output tokens. `wl cost --by angle` shows yours: how many findings of each angle and
model were confirmed, and what they cost.

<!-- navigation: npm run docs writes it -->

---

[← How a research is checked](research.md) · [All the pages](../pages.md) · [What we have measured →](measurements.md)
