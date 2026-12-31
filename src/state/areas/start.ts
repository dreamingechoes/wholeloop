// How a run starts: from a plan, a problem, a question, a scope, an outcome or a branch of one's own.
import type { RunEvent } from '../events.js'
import type { RunState } from '../run-state.js'

/** The state that the first event of a run gives, or null when a run cannot start with it. */
export function startOf(first: RunEvent | undefined): RunState | null {
  if (
    first?.type !== 'plan.started' &&
    first?.type !== 'scope.started' &&
    first?.type !== 'frame.started' &&
    first?.type !== 'discover.started' &&
    first?.type !== 'outcome.started' &&
    first?.type !== 'branch.started'
  )
    return null
  const plan = first.type === 'plan.started' ? first : null
  const question = first.type === 'discover.started' ? first : null
  const scope = first.type === 'scope.started' ? first : null
  const outcome = first.type === 'outcome.started' ? first : null
  const written = first.type === 'branch.started' ? first : null
  const flow = plan?.flow ?? question?.flow
  return {
    id: first.run,
    repo: first.repo,
    slug: first.slug,
    ...(flow ? { flow } : {}),
    workType: plan?.workType ?? 'feat',
    issue: plan?.issue ?? written?.issue ?? null,
    ...(plan?.tracker ? { tracker: plan.tracker } : {}),
    ...(plan?.requeuedFrom ? { requeuedFrom: plan.requeuedFrom } : {}),
    ...(plan?.chosen ? { chosen: plan.chosen } : {}),
    ...(plan?.criteria ? { criteria: {} } : {}),
    ...(plan?.sliceSlug ? { sliceSlug: plan.sliceSlug } : {}),
    ...(plan?.integrationBase ? { integrationBase: plan.integrationBase } : {}),
    ...(plan?.maintenance ? { maintenance: { ...plan.maintenance, at: plan.at } } : {}),
    ...(plan?.signal ? { signal: { ...plan.signal, at: plan.at } } : {}),
    after: plan?.after ?? null,
    ...(plan?.repairs ? { repairs: plan.repairs } : {}),
    lesson: plan?.lesson ?? null,
    kind: plan
      ? (plan.kind ?? 'change')
      : scope
        ? 'initiative'
        : question
          ? 'question'
          : outcome || written
            ? 'change'
            : 'problem',
    ...(scope ? { scopeOf: scope.initiative } : {}),
    ...(question
      ? {
          research: {
            question: question.question,
            budget: question.budget,
            spent: null,
            ...(question.sources ? { sources: question.sources } : {}),
          },
        }
      : {}),
    ...(plan?.gate ? { planReviews: { gate: { ...plan.gate }, used: 0, reviews: [] } } : {}),
    ...(plan?.budget === undefined ? {} : { planBudget: { budget: plan.budget, spent: null } }),
    slices: null,
    partOf: plan?.partOf ?? null,
    ...('from' in first && first.from ? { from: first.from } : {}),
    ...(plan?.goalOf ? { goalOf: { ...plan.goalOf, at: plan.at } } : {}),
    phase:
      plan || scope
        ? 'planning'
        : question
          ? 'researching'
          : outcome
            ? 'released'
            : written
              ? 'committed'
              : 'framing',
    specHash: null,
    branch: null,
    worktree: null,
    base: null,
    setupCommits: [],
    attempts: 0,
    limit: null,
    approvals: null,
    verify: null,
    lastCheck: null,
    history: [],
    followUp: 0,
    updates: 0,
    merging: null,
    baseline: null,
    commit: null,
    notes: [],
    buildStartedAt: null,
    buildCommits: [],
    committedTree: null,
    why: null,
    pr:
      outcome?.change?.url && outcome.number
        ? { url: outcome.change.url, number: outcome.number }
        : null,
    merge: outcome?.change ? { commit: outcome.change.commit, at: outcome.change.at } : null,
    ...(outcome
      ? {
          outside: {
            ...(outcome.purpose ? { purpose: outcome.purpose } : {}),
            ...(outcome.change ? { change: outcome.change } : {}),
            ...(outcome.since ? { since: outcome.since } : {}),
            ...(outcome.rollout ? { rollout: outcome.rollout } : {}),
          },
        }
      : {}),
    learned: null,
    lastSession: null,
    updatedAt: first.at,
  }
}
