<!-- trail: npm run docs writes it -->
[wholeloop](../../README.md) › [Documentation](../README.md) › [Reference](../pages.md#reference) › **What can change**

# What can change

What a new version can change, and what you can depend on.

<!-- contents: npm run docs writes them -->
## Table of contents

- [The four classes](#the-four-classes)
- [What a version number says](#what-a-version-number-says)
- [Your records only go forward](#your-records-only-go-forward)
- [A permission never grows](#a-permission-never-grows)
- [The class of each thing](#the-class-of-each-thing)
<!-- end of the contents -->

## The four classes

Every command, setting, skill, recipe and format of `wl` belongs to one of them:

| Class | What it means | What is in it today |
| --- | --- | --- |
| Stable | Only a major version changes it | Nothing until 1.0 |
| Provisional | A minor version can change it, and tells you how to go on | What you use every day |
| Experimental | Any minor version can change it, and it is off until you ask for it | What is below with that word, and OpenCode |
| Internal | No promise | The text that `wl` prints for people, what the skills say inside, what `wl` keeps to be faster, and the code of the package |

A script reads `--json` and the exit codes, which are provisional. It should not read the text for people.

## What a version number says

- **A patch**, such as 0.3.1 after 0.3.0, only corrects.
- **A minor**, such as 0.4.0, adds. Until 1.0 it can also break something, and its notes say what and what you have to do.
- **A major** is the only one that breaks, from 1.0 on. What is stable is announced as leaving at least one minor version
  and 90 days before.

## Your records only go forward

A version reads the records of every one that was published before it. An older one does not write in the records of a
later one, because it would skip what it does not know and act on the rest:

```text
The records in /home/ada/.local/state/wholeloop were written by wl 0.4.0, and this is wl 0.3.2. An older version does not write in them.
```

Install that version again. To stay in the older one, put back the copy of your records that you made before.
[Files](files.md) says where they are. `wl status`, `wl log` and the rest that only read still work.

## A permission never grows

When the meaning of a policy changes, the one that you gave stops working and you give another. A field that an earlier
version did not write takes the value that allows less.

## The class of each thing

<!-- generated: classes -->

### Commands

**Provisional:**

```text
answer build check clean config confirm cost discover doctor done drop factory flow frame goal
guides install learn lessons log maintain next open plan policy pr prepare qa release repo review
rollout rules run setup signals status template tour uninstall view
```

**Experimental in `wl policy grant`:**

```text
--integration --merges --revert --expose --follow-ups --iterations --maintain --goals
```

### Skills

**Provisional:**

```text
wl-build wl-discover wl-frame wl-goal wl-learn wl-plan wl-qa wl-review wl-rollout wl-setup wl-view
```

### Settings

**Provisional:**

```text
against-client against-model agent-programs app-ready app-start app-timeout approvals attribution
branch build-client build-easy-client build-easy-model build-hard-client build-hard-model
build-model chain check-files checkpoints decision-against escalate factory-fallback
factory-interval factory-parallel factory-pause-after factory-restarts flow format goal-files
goal-patience goal-readings guides host issue-template limit notify-about notify-before
notify-quiet notify-summary plan-angles plan-budget plan-client plan-minimum plan-model plan-rounds
policy-person policy-rehearsal pr-template prd-budget prd-template preview-header proof-folder qa
qa-client qa-model qa-readers qa-refute-client qa-refute-model qa-rounds qa-tests-client
qa-tests-model queue-assigned queue-authors queue-incomplete queue-order queue-priorities
queue-signals queue-states reader-fallback research-angles research-budget research-client
research-model research-parallel research-required research-sources reserve-client reserve-model
reserved-for reserved-limit reserved-rounds review-angles review-client review-minimum review-model
review-parallel review-refute-client review-refute-model review-rounds rewritten-files run-client
run-model run-review setup signal-template signals-action signals-details signals-interval site
spec-template terminal test-format test-paths test-report test-sensitivity turn-env turn-silence
verify verify-research workspace worktree-links worktrees
```

**Experimental:**

```text
expose-interval expose-wait merge-method merge-wait merge-watch queue-goals
```

### JSON schemas

**Provisional:**

```text
answer@1 board@1 build-answer@1 build-commit@1 build-finish@2 build-note@1 build-remove@1
build-start@1 build-unreproduced@1 build-update@1 case-against@1 case-said@1 check-list@1 check@2
clean-folders@1 clean@1 config-apply@1 config-detect@1 config@1 confirm@1 convention@1
cost-angles@1 cost-difficulty@1 cost@1 discover-angles@1 discover-ask@1 discover-check@1
discover-finding@1 discover-finish@1 discover-read@1 discover-result@1 discover-run@1
discover-start@1 discover-verify@1 doctor@1 done@1 drop@1 error@1 event@1 event@2 factory-accept@1
factory-next@1 factory-service-check@1 factory-service@1 factory@1 flow@1 frame-decide@1
frame-start@1 goal-allow@1 goal-approve@1 goal-check@1 goal-start@1 goal@1 goals@1 guides@1
install@1 learn-task@1 learn@1 lessons-retire@1 lessons@1 log@1 maintenance-item@1 maintenance@1
next@1 open@1 outcome-start@1 outside-release@1 plan-approve@1 plan-check@1 plan-publish@1
plan-reserve@1 plan-review@1 plan-start@1 policy-rehearsal@1 policy-report@1 policy-review@1
policy@1 pr-start@1 pr-status@1 pr@1 prepare@1 proof-check@1 proof@1 qa@1 recipe@1 release@1
repo-moved@1 review-accept@1 review-angles@1 review-run@1 review@1 rollout@1 rules@1 run@1
setup-try@1 setup@2 signal-explained@1 signal-template@1 signal@1 signals@1 status@2 template@2
tour@1 uninstall@1 view@1
```

### Recorded events

**Provisional:**

```text
discover.started discover.asked discover.checked discover.finished discover.angle
discover.angle-reading discover.angle-asked discover.angle-found discover.angle-read
discover.angle-looked discover.angle-turn guide.given step.forecast discover.verifying
discover.result discover.verified frame.started frame.decided goal.started goal.checked goal.agreed
goal.read goal.continued goal.ended decision.case-started decision.case-point decision.case-settled
decision.case-ended plan.started plan.checked plan.reviewed plan.review-extended plan.approved
plan.publication-shown plan.published scope.started scope.approved build.settings-requested
build.settings-decided build.preparing build.preparation-cleared build.setup build.started
check.recorded goal.unmeasured goal.allowed reserved.extended reserved.written reserved.accepted
check.unsettled check.unable check.baseline build.committed build.noted build.unreproduced
build.answered build.replanned build.kept build.reviewed review.extended review.accepted
notes.retired pr.observed pr.followUp pr.opened pr.ready factory.worktree factory.stopped
factory.commented factory.moved factory.seen factory.watch-started factory.passed factory.paused
factory.unpaused factory.watch-ended factory.escalated factory.notified factory.answered
factory.resumed factory.answer-refused headless.started headless.turn-started headless.client
headless.conversation headless.interrupted headless.ended headless.turn headless.moved-up
headless.reviewed headless.stopped headless.refused headless.replied task.noted task.accepted
policy.reviewed policy.overridden build.reopened build.updating pr.updated pr.body-updated
pr.closed run.dropped outcome.started branch.started branch.checked outcome.updated outcome.written
run.done pr.merged criterion.confirmed learn.checked learn.slice-completed learn.checkpoint
learn.flag-removal learn.next-task learn.board-shown learn.board errors.read errors.known
release.launch release.deployment-pending release.deployment-settled rollout.updated metric.defined
metric.read metric.tool-defined metric.tool-read integration.tool-requested integration.prepared
success.before-change success.rehearsed rehearse.refused learn.recorded
```

**Experimental:**

```text
policy.integrated policy.merging policy.not-merged policy.merged policy.merge-checked
policy.reverting policy.not-reverted policy.revert-merging policy.reverted policy.merge-over
policy.released
```

### Recipes

**Provisional:**

```text
agent-docker confluence-documents container-docker flipper-exposure github-column github-issues
github-milestone http-page-weight jira-issues launchdarkly-exposure linear-issues markdown-list
notify-linux notify-macos notion-documents npm-updates posthog-signups sentry-errors slack-notice
```

### Conventions

**Provisional:**

```text
cmake dotnet elixir go gradle javascript just make maven php python ruby rust swift task
```

<!-- end: classes -->

<!-- navigation: npm run docs writes it -->

---

[← Files](files.md) · [All the pages](../pages.md) · [JSON contracts →](contracts.md)
