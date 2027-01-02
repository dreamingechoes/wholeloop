// What a new version of wl can change, for each thing that a person can depend on (#783). It is one list, so
// that the promise can be read and decided as a whole. The gate fails for a thing that is not in it.

/** From the promise that is hardest to change to the easiest. What is internal has no promise and no name here. */
export const CLASSES = ['stable', 'provisional', 'experimental'] as const
export type Class = (typeof CLASSES)[number]

const names = (text: string): readonly string[] => text.trim().split(/\s+/)

type Kind = 'commands' | 'skills' | 'settings' | 'schemas' | 'events' | 'recipes' | 'conventions'

/** Each thing under its class. Before 1.0 nothing is stable. */
export const STABILITY: Record<Kind, Partial<Record<Class, readonly string[]>>> = {
  commands: {
    provisional: names(`
      answer build check clean config confirm cost discover doctor done drop factory flow frame
      goal guides install learn lessons log maintain next open plan policy pr prepare qa release
      repo review rollout rules run setup signals status template tour uninstall view
    `),
  },
  skills: {
    provisional: names(`
      wl-build wl-discover wl-frame wl-goal wl-learn wl-plan wl-qa wl-review wl-rollout wl-setup
      wl-view
    `),
  },
  settings: {
    provisional: names(`
      against-client against-model agent-programs app-ready app-start app-timeout approvals
      attribution branch build-client build-easy-client build-easy-model build-hard-client
      build-hard-model build-model chain check-files checkpoints decision-against escalate
      factory-fallback factory-interval factory-parallel factory-pause-after factory-restarts flow
      format goal-files goal-patience goal-readings guides host issue-template limit notify-about
      notify-before notify-quiet notify-summary plan-angles plan-budget plan-client plan-minimum
      plan-model plan-rounds policy-person policy-rehearsal pr-template prd-budget prd-template
      preview-header proof-folder qa qa-client qa-model qa-readers qa-refute-client
      qa-refute-model qa-rounds qa-tests-client qa-tests-model queue-assigned queue-authors
      queue-incomplete queue-order queue-priorities queue-signals queue-states reader-fallback
      research-angles research-budget research-client research-model research-parallel
      research-required research-sources reserve-client reserve-model reserved-for reserved-limit
      reserved-rounds review-angles review-client review-minimum review-model review-parallel
      review-refute-client review-refute-model review-rounds rewritten-files run-client run-model
      run-review setup signal-template signals-action signals-details signals-interval site
      spec-template terminal test-format test-paths test-report test-sensitivity turn-env
      turn-silence verify verify-research workspace worktree-links worktrees
    `),
    experimental: names(`
      expose-interval expose-wait merge-method merge-wait merge-watch queue-goals
    `),
  },
  schemas: {
    provisional: names(`
      answer@1 board@1 build-answer@1 build-commit@1 build-finish@2 build-note@1 build-remove@1
      build-start@1 build-unreproduced@1 build-update@1 case-against@1 case-said@1 check-list@1
      check@2 clean-folders@1 clean@1 config-apply@1 config-detect@1 config@1 confirm@1
      convention@1 cost-angles@1 cost-difficulty@1 cost@1 discover-angles@1 discover-ask@1
      discover-check@1 discover-finding@1 discover-finish@1 discover-read@1 discover-result@1
      discover-run@1 discover-start@1 discover-verify@1 doctor@1 done@1 drop@1 error@1 event@1
      event@2 factory-accept@1 factory-next@1 factory-service-check@1 factory-service@1 factory@1
      flow@1 frame-decide@1 frame-start@1 goal-allow@1 goal-approve@1 goal-check@1 goal-start@1
      goal@1 goals@1 guides@1 install@1 learn-task@1 learn@1 lessons-retire@1 lessons@1 log@1
      maintenance-item@1 maintenance@1 next@1 open@1 outcome-start@1 outside-release@1
      plan-approve@1 plan-check@1 plan-publish@1 plan-reserve@1 plan-review@1 plan-start@1
      policy-rehearsal@1 policy-report@1 policy-review@1 policy@1 pr-start@1 pr-status@1 pr@1
      prepare@1 proof-check@1 proof@1 qa@1 recipe@1 release@1 repo-moved@1 review-accept@1
      review-angles@1 review-run@1 review@1 rollout@1 rules@1 run@1 setup-try@1 setup@2
      signal-explained@1 signal-template@1 signal@1 signals@1 status@2 template@2 tour@1
      uninstall@1 view@1
    `),
  },
  events: {
    provisional: names(`
      discover.started discover.asked discover.checked discover.finished discover.angle
      discover.angle-reading discover.angle-asked discover.angle-found discover.angle-read
      discover.angle-looked discover.angle-turn guide.given step.forecast discover.verifying
      discover.result discover.verified frame.started frame.decided goal.started goal.checked
      goal.agreed goal.read goal.continued goal.ended decision.case-started decision.case-point
      decision.case-settled decision.case-ended plan.started plan.checked plan.reviewed
      plan.review-extended plan.approved plan.publication-shown plan.published scope.started
      scope.approved build.settings-requested build.settings-decided build.preparing
      build.preparation-cleared build.setup build.started check.recorded goal.unmeasured
      goal.allowed reserved.extended reserved.written reserved.accepted check.unsettled
      check.unable check.baseline build.committed build.noted build.unreproduced build.answered
      build.replanned build.kept build.reviewed review.extended review.accepted notes.retired
      pr.observed pr.followUp pr.opened pr.ready factory.worktree factory.stopped factory.commented
      factory.moved factory.seen factory.watch-started factory.passed factory.paused
      factory.unpaused factory.watch-ended factory.escalated factory.notified factory.answered
      factory.resumed factory.answer-refused headless.started headless.turn-started
      headless.client headless.conversation headless.interrupted headless.ended headless.turn
      headless.moved-up headless.reviewed headless.stopped headless.refused headless.replied
      task.noted task.accepted policy.reviewed policy.overridden build.reopened build.updating pr.updated
      pr.body-updated pr.closed run.dropped outcome.started branch.started branch.checked
      outcome.updated outcome.written run.done pr.merged criterion.confirmed learn.checked
      learn.slice-completed learn.checkpoint learn.flag-removal learn.next-task learn.board-shown
      learn.board errors.read errors.known release.launch release.deployment-pending
      release.deployment-settled rollout.updated metric.defined metric.read metric.tool-defined
      metric.tool-read integration.tool-requested integration.prepared success.before-change
      success.rehearsed rehearse.refused learn.recorded
    `),
    experimental: names(`
      policy.integrated policy.merging policy.not-merged policy.merged policy.merge-checked
      policy.reverting policy.not-reverted policy.revert-merging policy.reverted policy.merge-over
      policy.released
    `),
  },
  recipes: {
    provisional: names(`
      agent-docker confluence-documents container-docker flipper-exposure github-column
      github-issues github-milestone http-page-weight jira-issues launchdarkly-exposure
      linear-issues markdown-list notify-linux notify-macos notion-documents npm-updates
      posthog-signups sentry-errors slack-notice
    `),
  },
  conventions: {
    provisional: names(`
      cmake dotnet elixir go gradle javascript just make maven php python ruby rust swift task
    `),
  },
}

/**
 * The options that are experimental in a command that is not, by the form that has them: what a policy does
 * after a pull request is ready, and the work that starts alone.
 */
export const EXPERIMENTAL_OPTIONS: Readonly<Record<string, readonly string[]>> = {
  'wl policy grant': names('integration merges revert expose follow-ups iterations maintain goals'),
}

/** Whether an option of a form can change more than its command. */
export const isExperimental = (usage: string, option: string): boolean =>
  Object.entries(EXPERIMENTAL_OPTIONS).some(
    ([form, own]) => usage.startsWith(form) && own.includes(option),
  )

/** The class of a thing, or null when nobody gave it one. */
export const classOf = (kind: Kind, name: string): Class | null =>
  CLASSES.find((one) => STABILITY[kind][one]?.includes(name)) ?? null
