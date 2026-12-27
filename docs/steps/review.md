<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [The steps](../README.md#the-steps) › **Review a change**

# Review a change

You get the problems that somebody who did not write the change can see, each one with its file and its line.

<!-- contents: npm run docs writes them -->
## Table of contents

- [At a glance](#at-a-glance)
- [When to use it, and when not to](#when-to-use-it-and-when-not-to)
- [How it works](#how-it-works)
- [Example](#example)
- [Options that matter](#options-that-matter)
- [What can go wrong](#what-can-go-wrong)
<!-- end of the contents -->

## At a glance

| | |
| --- | --- |
| Command | [`wl review`](../reference/commands/review.md) |
| Skill | `/wl-review` in Claude Code, `$wl-review` in Codex, `@wl-review` in OpenCode |
| Reads | The change, its spec or its description, and the rules of the repository |
| Leaves | A list of problems, or none. It changes no file |
| You decide | What to correct, and whether anything is published |

## When to use it, and when not to

Use it before you merge something that matters, for your own change or for the pull request of a teammate. The checks
prove what they test, and a reviewer looks for what they do not.

Start it in a new session. A conversation that wrote the code already believes that it is right.

For a small change, one reader is enough. [Several, one for each question](../guides/angles.md), find the same more
reliably and cost more.

## How it works

```mermaid
flowchart TB
  change[(The change)] --> read(Read it with the spec):::make
  read --> found(Note each problem with its line):::make
  found --> check[wl checks that the line exists]
  check --> report[(The review)]
  report --> you{{You decide}}
  you -- correct it --> build(Build again):::make
  you -- publish it --> post[wl posts it on the pull request]
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
  classDef make fill:#ede9fe,stroke:#6d28d9,color:#2a1065
```

1. You name a change, a branch or a pull request. `wl` keeps the exact commit that is reviewed.
2. The model reads it next to what was asked for. Without a spec, the description of the pull request says it.
3. It notes only problems that it can place in a line. A general opinion is not a finding.
4. You read the list. Nothing is published until you do it from your own terminal.
5. When you review it again later, `wl` shows only what changed and the findings of before.

## Example

In Claude Code, in a new session. The words of a model change from one time to another:

> **You:** `/wl-review clear-dates`
>
> **Claude:** I found nothing to change in `clear-dates` (commit 285a246). […]
>
> - **Spec:** `dates.js` formats the date in the requested English form and writes it in UTC, so the local time zone can't
>   shift the day.
> - **Scope:** only `dates.js` and its test file changed.
> - **Tests:** the time-zone test reloads the module under each zone, so removing `timeZone: 'UTC'` should make it fail in
>   the zone behind UTC. I judged this from the code and did not run that variation.
>
> […] Findings: 0

In a terminal, with one reader for each question:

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

## Options that matter

| Option or setting | What it changes |
| --- | --- |
| `wl review run <target>` | [One reader for each question](../guides/angles.md), at the same time, and a score |
| `--angles security,tests` | Only those questions, for one review |
| `--post` | Publishes the finished review. Only you can, in your terminal |
| `review-model` | Which model reviews. Another one than the builder sees more |

All of them: [`wl review`](../reference/commands/review.md) and [the settings of the reviews](../reference/settings/reviews.md).

## What can go wrong

| Message | What to do |
| --- | --- |
| `… has no build to review.` | Build it first, or name a branch or a pull request |
| `The files of … have not passed the checks as they are now.` | Run `wl check --for <slug>`. A review counts only for files that passed |
| `There is no change to review.` | The branch has no commits over the default one |
| `Another review of … is running.` | Wait for it. The second one starts nothing |
| `A reviewer changed files in its checkout, so this review does not count.` | Run it again, or choose another client for the review |

<!-- navigation: npm run docs writes it -->

---

[← Build a change](build.md) · [All the pages](../pages.md) · [Open a pull request →](pull-request.md)
