<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Contributing](../pages.md#contributing) › **Find your way in the code**

# Find your way in the code

Where each decision is made, so that you can change one without reading everything around it.

<!-- contents: npm run docs writes them -->
## Table of contents

- [The layers](#the-layers)
- [What happens in a command](#what-happens-in-a-command)
- [Where each decision is made](#where-each-decision-is-made)
- [Keep it true](#keep-it-true)
<!-- end of the contents -->

## The layers

| Layer | Where | What it is |
| --- | --- | --- |
| Commands | `src/cli`, and each `command.ts` or `*-command.ts` | Reads the arguments, calls the parts and prints |
| Parts | The other folders of `src`, and `adapters` | One for each step or subject, such as `build`, `review` or `factory` |
| State | `src/state` | The only code that reads and writes what `wl` records |
| Base | `src/contracts` and `src/shared` | The shape of what is recorded and printed, and what everybody uses |

A file imports from its own layer or from one below it. [layers.json](../../scripts/layers.json) says the layer
of each folder, and the gate fails when an import goes up.

Three places are the only ones that know something:

- **`src/state`** knows how a record is stored. Everybody else asks for a run, and gets what its events say.
  [`knownRun`](../../src/state/kept-runs.ts) reads a run of long ago once, and again when anything changed.
- **`src/hosts`** knows GitHub and GitLab. The rest works with a change, whatever its host calls it.
- **`adapters`** knows each client. The rest works with a turn and a session.

## What happens in a command

```mermaid
flowchart TB
  main["Find the command<br/>src/cli/run.ts"] --> guard["May a turn do this?<br/>src/run/guard.ts"]
  guard -- no --> refuse["Say why, and what to do next"]
  guard -- yes --> command["Read the arguments<br/>command.ts"]
  command --> decide["Do the conditions hold?<br/>the part of the step"]
  store[("The record<br/>src/state")] --> decide
  decide -- no --> refuse
  decide -- yes --> act["Do it<br/>git, src/hosts, adapters"]
  act --> print["Say it, and what comes next"]
  act --> store
  classDef default fill:#f6f8fa,stroke:#57606a,color:#1f2328
```

A refusal is a `CliError` with what to do next, and `src/cli/run.ts` is the only
place that turns it into text and an exit code.

What must not happen twice on another service, such as a merge or a new task, has one more record, written
**before** it. If the answer is lost, the next command finds that record and asks the service what happened,
instead of doing it again.

## Where each decision is made

Each row has the function that decides, and the tests to run after changing it. The tests that are named are the
first ones to read, and not all that there are.

### What is committed, and who approved it

| Decision | Where | Tests |
| --- | --- | --- |
| Whether a plan can be approved | [`changeApprovalProblems`](../../src/plan/validation.ts) | [approval](../../test/plan/approval.test.ts) |
| Whether the person answered, or somebody else did | [`requireReply`](../../src/person/heard.ts), [`whereFrom`](../../src/person/place.ts) | [person](../../test/shared/person.test.ts), [heard](../../test/shared/heard.test.ts) |
| Whether the checks passed on exactly these files | [`requirePassed`](../../src/build/commit.ts), [`treeSnapshot`](../../src/build/tree.ts) | [build-commit](../../test/build/build-commit.test.ts), [exact](../../test/build/exact.test.ts) |
| Whether the change altered its own checks | [`alteredChecks`](../../src/build/altered.ts) | [altered](../../test/build/altered.test.ts), [altered-flow](../../test/build/altered-flow.test.ts) |
| Who read a change, why it went back and what each round cost | [`recordedHistory`](../../src/run/history.ts), [`announceEnd`](../../src/run/phase-lines.ts), [`entryOf`](../../src/view/entry.ts), [`workTable`](../../src/pr/recorded.ts), [`acceptanceTable`](../../src/pr/recorded.ts) | [recorded phases](../../test/run/recorded-phases.test.ts) |
| Which flow a change keeps from plan to commit | [`originsOf`](../../src/plan/origins.ts), [`requireSameFlow`](../../src/run/command.ts), [`preview`](../../src/run/flow-command.ts) | [choice](../../test/run/flow-choice.test.ts), [resume](../../test/run/flow-resume.test.ts), [factory](../../test/factory/flow-resume.test.ts), [limits](../../test/run/flow-policy.test.ts), [full](../../test/run/flow-path.test.ts), [light](../../test/run/flow-light.test.ts) |
| Which defaults a flow supplies across settings files | [`resolvedSetting`](../../src/check/settings.ts), [`buildGate`](../../src/run/clients.ts), [`specGate`](../../src/run/clients.ts) | [flow](../../test/check/flow.test.ts), [setup](../../test/setup/questions.test.ts) |
| Whether a review is good enough | [`standingOf`](../../src/review/gate.ts) | [gate](../../test/review/gate.test.ts), [angles](../../test/review/angles.test.ts) |
| Whether the result is accepted, and by whom | [`accept`](../../src/build/commit.ts) | [build-commit](../../test/build/build-commit.test.ts) |
| When checks, acceptance and review release a tree | [`standingNow`](../../src/review/round.ts), [`inspectBuild`](../../src/review/acceptance.ts), [`roundStop`](../../src/review/gate.ts) | [sessions and runs](../../test/review/qa-build.test.ts), [factory](../../test/factory/held-build.test.ts) |

### What can happen without a person

| Decision | Where | Tests |
| --- | --- | --- |
| What a turn of a model may ask of `wl` | [`guardHeadless`](../../src/run/guard.ts) | [headless-stops](../../test/run/headless-stops.test.ts), [refused-commit](../../test/run/refused-commit.test.ts) |
| Which variables a turn and its checks receive | [`pick`](../../src/shared/variables.ts), [`variablesOf`](../../src/policy/variables.ts) | [variables](../../test/run/variables.test.ts) |
| Whether its walls hold | [`requireIsolation`](../../src/policy/isolation.ts) | [isolation](../../test/run/isolation.test.ts) |
| Whether a policy covers a step | [`authorize`](../../src/policy/decision.ts), [`activePolicy`](../../src/policy/policy.ts) | [policy](../../test/policy/policy.test.ts) |
| Whether something is left of its limits | [`limitProblem`](../../src/run/limit.ts), [`allowance`](../../src/factory/watch-limits.ts) | [limits](../../test/factory/limits.test.ts), [watch-limits](../../test/factory/watch-limits.test.ts) |
| Whose tasks count | [`trustOf`](../../src/factory/authors.ts) | [authors](../../test/factory/authors.test.ts), [stranger](../../test/factory/stranger.test.ts) |
| Which task is next, and why the others wait | [`chooseItems`](../../src/factory/choose.ts) | [choose](../../test/factory/choose.test.ts) |
| Whether the task still asks for the same | [`taskNow`](../../src/factory/task-now.ts) | [task-now](../../test/factory/task-now.test.ts), [task-changed](../../test/factory/task-changed.test.ts) |
| Whether an action can still be done, right before it | [`lastLook`](../../src/factory/last-look.ts) | [outside](../../test/factory/outside.test.ts) |

### What others can see

| Decision | Where | Tests |
| --- | --- | --- |
| Whether a build can be proposed | [`readBuild`](../../src/pr/publishable.ts), [`readGrant`](../../src/pr/publishable.ts) | [pr](../../test/pr/pr.test.ts) |
| When its branch is pushed and its draft opened | [`createPull`](../../src/pr/publish.ts), [`pushBranch`](../../src/pr/push.ts) | [pr](../../test/pr/pr.test.ts), [pulls-crash](../../test/factory/pulls-crash.test.ts) |
| When a draft is ready for review | [`readyByPolicy`](../../src/pr/publishable.ts), [`markReady`](../../src/pr/publish.ts) | [pr](../../test/pr/pr.test.ts), [pulls](../../test/factory/pulls.test.ts) |
| What `wl` changes of a description that a person edited | [`refreshBody`](../../src/pr/description.ts) | [body](../../test/pr/body.test.ts) |
| When a branch that somebody wrote is proposed | [`publishBranch`](../../src/pr/branch.ts) | [branch](../../test/pr/branch.test.ts), [branch-open](../../test/pr/branch-open.test.ts) |
| When a plan becomes issues | [`publishPlan`](../../src/publication/command.ts), [`targetOf`](../../src/publication/target.ts) | [publish](../../test/publication/publish.test.ts) |
| When a signal becomes a task | [`signalsPass`](../../src/signals/pass.ts), [`sendOne`](../../src/signals/send.ts) | [send](../../test/signals/send.test.ts), [pass](../../test/signals/pass.test.ts) |
| When a result becomes the next task | [`sendNextTask`](../../src/learn/next-task.ts) | [policy-learn](../../test/learn/policy-learn.test.ts) |
| When a task gets a comment or another state | [`repeatComments`](../../src/factory/comment.ts), [`moveCards`](../../src/factory/move.ts) | [comment](../../test/factory/comment.test.ts), [move](../../test/factory/move.test.ts) |
| When a reader may use another client and what the policy charges | [`nextReader`](../../src/run/reader-fallback.ts), [`runAngles`](../../src/review/run-angles.ts), [`turnOfAngle`](../../src/run/angles.ts) | [choice](../../test/run/choice.test.ts), [review angles](../../test/run/review-angles.test.ts) |
| Which acceptance failures count and where a case runs | [`qaPlan`](../../src/run/clients.ts), [`inspectQa`](../../src/review/qa-run.ts), [`joinQa`](../../src/review/qa-report.ts), [`tryCommand`](../../src/build/reserved.ts) | [qa](../../test/review/qa.test.ts), [outcomes](../../test/review/qa-outcomes.test.ts), [parallelism and retries](../../test/review/qa-limits.test.ts), [reader instructions](../../test/review/qa-coverage.test.ts), [missing test](../../test/review/qa-demonstration.test.ts) |
| When a review is posted | [`reviewCommand`](../../src/review/command.ts) | [review](../../test/review/review.test.ts) |
| When a refused rehearsal is told in its pull request | [`comment`](../../src/learn/rehearsal-comment.ts) | [rehearse](../../test/learn/rehearse.test.ts) |
| When a board is created | [`boardCommand`](../../src/board/command.ts) | [board](../../test/board/board.test.ts) |
| When the person is told something | [`tellNotices`](../../src/factory/tell.ts), [`sendAbout`](../../src/factory/notify.ts) | [tell](../../test/factory/tell.test.ts) |

### What reaches the people who use it

| Decision | Where | Tests |
| --- | --- | --- |
| When a change goes into the integration branch | [`integrateRun`](../../src/factory/integration.ts) | [integration](../../test/factory/integration.test.ts) |
| What a merge needs | [`judge`](../../src/factory/merge.ts), [`mergeConditions`](../../src/policy/later.ts) | [merge](../../test/factory/merge.test.ts), [merge-grant](../../test/policy/merge-grant.test.ts) |
| When it is merged, and once | [`perform`](../../src/factory/merge.ts), [`settleMerges`](../../src/factory/merge.ts) | [merge-once](../../test/factory/merge-once.test.ts), [merge-refused](../../test/factory/merge-refused.test.ts) |
| When a merge is taken back | [`lookAtMerges`](../../src/factory/after-merge.ts), [`openRevert`](../../src/factory/revert.ts) | [merge-broken](../../test/factory/merge-broken.test.ts), [merge-back](../../test/factory/merge-back.test.ts) |
| When it counts as released | [`release`](../../src/release/release.ts), [`releasePass`](../../src/factory/settle-release.ts) | [release](../../test/release/release.test.ts), [merge-release](../../test/factory/merge-release.test.ts) |
| When a flag moves by the hand of a person | [`prepare`](../../src/rollout/rolling.ts), [`readExposure`](../../src/rollout/exposure.ts) | [rollout-approval](../../test/rollout/rollout-approval.test.ts) |
| When a policy moves a flag, or puts it back | [`followRollouts`](../../src/factory/rollouts.ts) | [policy-steps](../../test/rollout/policy-steps.test.ts), [policy-harm](../../test/rollout/policy-harm.test.ts) |
| Whether a change stays | [`learn`](../../src/learn/learn.ts), [`learnCheckpoint`](../../src/learn/checkpoint.ts) | [checkpoints](../../test/learn/checkpoints.test.ts), [policy-learn](../../test/learn/policy-learn.test.ts) |

## Keep it true

The gate fails when:

- A file or a function of these tables is no longer there.
- A file that writes on the code host is in none of them.
- An exported function or class has no comment that an editor can show, one that only repeats its name or one that is only clear
  beside another.
- Something is exported and no other file uses it. The contracts are the exception, because other programs read them.

Write in that comment what the name and the types do not say: what it guarantees, when it refuses, or why it
exists when something simpler looks possible.

```ts
/**
 * Why this cannot be done now, as the start of a sentence, or null when it can. Call it right before the
 * action, after everything that waits for an answer.
 */
```

<!-- navigation: npm run docs writes it -->

---

[← Add a code host](../extending/code-host.md) · [All the pages](../pages.md) · [Write documentation →](documentation.md)
