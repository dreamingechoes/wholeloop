// What a policy did outside with nobody there: integrating, merging and reverting.
import type { Reducers } from './area.js'

export const policyEvents = {
  'policy.overridden'(state, event) {
    state.policyDecisions = state.policyDecisions?.map((decision) =>
      decision.point === event.point && !decision.replaced
        ? { ...decision, replaced: event.note }
        : decision,
    )
  },
  'policy.integrated'(state, event) {
    state.integrated = { branch: event.branch, commit: event.commit }
    delete state.factoryStop
    if (state.headless)
      state.headless.stop = {
        reason: 'endpoint',
        message: 'Reached integrated.',
        next: 'Review the integration pull request.',
      }
  },
  'policy.merging'(state, event) {
    const { url, number, branch, head, base, method, at, queued, policy } = event
    state.policyMerge = {
      ...{ url, number, branch, head, base, method, at },
      ...(queued ? { queued } : {}),
    }
    // A merge that was asked for again after an interruption is still one decision.
    state.laterDecisions = [
      ...(state.laterDecisions ?? []).filter(({ point }) => point !== 'merge'),
      { ...policy, at },
    ]
  },
  'policy.not-merged'(state, event) {
    if (state.policyMerge) state.policyMerge.refused = event.reason
    // The answer that was lost is known by now.
    if (state.seen)
      state.seen = state.seen.filter(
        ({ action, result }) => action !== 'merge' || result !== 'not known',
      )
    state.laterDecisions = state.laterDecisions?.filter(({ point }) => point !== 'merge')
  },
  'policy.merged'(state, event) {
    if (!state.policyMerge) return
    Object.assign(state.policyMerge, {
      commit: event.commit,
      base: event.base,
      mergedAt: event.mergedAt,
    })
    delete state.factoryStop
    if (state.headless)
      state.headless.stop = {
        reason: 'endpoint',
        message: `Merged into ${state.policyMerge.branch} by the policy.`,
        next: `wl release ${state.slug}`,
      }
  },
  'policy.merge-checked'(state, event) {
    if (!state.policyMerge) return
    Object.assign(state.policyMerge, {
      ...{ pipeline: event.pipeline, checkedAt: event.at },
      ...(event.checks.length ? { checks: event.checks } : {}),
      ...(event.broke ? { broke: true } : {}),
    })
  },
  'policy.reverting'(state, event) {
    if (state.policyMerge)
      state.policyMerge.revert = { url: event.url, number: event.number, head: event.head }
  },
  'policy.not-reverted'(state, event) {
    if (state.policyMerge) state.policyMerge.notReverted = event.reason
  },
  'policy.reverted'(state, event) {
    if (state.policyMerge?.revert) state.policyMerge.revert.commit = event.commit
  },
  'policy.merge-over'(state, event) {
    if (state.policyMerge) state.policyMerge.over = event.by
  },
} satisfies Partial<Reducers>
