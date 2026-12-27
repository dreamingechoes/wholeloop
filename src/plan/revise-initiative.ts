// Re-approval changes the plan ahead of the work. Started slices kept their order and the
// dependencies they were built against, and a drop stays in the record even when removed (#178).
import type { Scope, Slice } from '../state/events.js'
import { type RunState, releaseStarted } from '../state/run-state.js'
import { needs, scopeRuns, sliceRuns } from './initiative.js'

const slugs = (slices: readonly Slice[]) => slices.map((slice) => slice.slug)
const sameSlugs = (before: readonly string[], after: readonly string[]) =>
  before.length === after.length && before.every((slug) => after.includes(slug))

/**
 * Why an approved initiative cannot change in this way, or an empty list. What was started keeps
 * its order and what it needs.
 */
export function revisionProblems(
  initiative: RunState,
  revised: Slice[],
  runs: readonly RunState[],
  scopes: readonly Scope[] = [],
): string[] {
  const before = initiative.slices ?? []
  const previous = slugs(before)
  const next = slugs(revised)
  const dropped = new Set(
    sliceRuns(initiative, runs)
      .filter(({ run }) => run?.phase === 'dropped')
      .map(({ slice }) => slice.slug),
  )
  const merged = new Set(
    sliceRuns(initiative, runs).flatMap(({ slice, run }) => (run?.merge ? [slice.slug] : [])),
  )
  const problems = scopeRevisionProblems(initiative, runs, scopes)
  sliceRuns(initiative, runs).forEach(({ slice, run }, index) => {
    const { slug } = slice
    if (!run || run.phase === 'dropped') return
    const position = next.indexOf(slug)
    if (position === -1) {
      problems.push(`${slug} has already started; drop it with wl drop ${slug} first, or keep it.`)
      return
    }
    const scope = revised[position]?.scope
    if (slice.scope && scope && slice.scope !== scope)
      problems.push(`${slug} has already started; keep it in ${slice.scope}.`)
    // The order only means something within a scope, which a split may have just created.
    const together = (name: string) => revised.find((other) => other.slug === name)?.scope === scope
    // Adding or removing another slice can change the number without moving this slice past
    // work that was listed alongside it. The dependencies, including the default, still hold.
    const wasAhead = previous
      .slice(0, index)
      .filter((name) => next.includes(name) && !dropped.has(name) && together(name))
    const isAhead = next
      .slice(0, position)
      .filter((name) => previous.includes(name) && !dropped.has(name) && together(name))
    if (!sameSlugs(wasAhead, isAhead))
      problems.push(
        `${slug} has already started; keep it in the same order as the other slices still listed.`,
      )
    const waits = needs(revised, position)
    if (scope) {
      // A split can take away a slice it waited for, which has merged. It cannot add one that has not.
      const added = waits.find((name) => !merged.has(name) && !needs(before, index).includes(name))
      if (added) problems.push(`${slug} has already started; it cannot wait for ${added} now.`)
    } else if (!sameSlugs(needs(before, index), waits))
      problems.push(`${slug} has already started; keep the slices it waits for as approved.`)
  })
  revised.forEach(({ slug }, index) => {
    if (dropped.has(slug)) return
    for (const dependency of needs(revised, index))
      if (dropped.has(dependency))
        problems.push(
          `${slug} waits for ${dependency}, which was dropped; change its after line or keep it independent with after none.`,
        )
  })
  return problems
}

/** What a scope keeps once its release has started, since the evidence was read for that. */
function scopeRevisionProblems(
  initiative: RunState,
  runs: readonly RunState[],
  revised: readonly Scope[],
): string[] {
  if (!initiative.scopes)
    return revised.length && releaseStarted(initiative)
      ? [
          `The rollout of ${initiative.slug} has started, so it can no longer be split into scopes. Plan the rest as another initiative.`,
        ]
      : []
  return scopeRuns(initiative, runs).flatMap(({ scope, run }) => {
    if (!run || run.phase === 'dropped' || !releaseStarted(run)) return []
    const now = revised.find(({ slug }) => slug === scope.slug)
    if (!now) return [`The rollout of ${scope.slug} has started; keep the scope.`]
    return [
      ...(now.flag === scope.flag
        ? []
        : [`The rollout of ${scope.slug} has started; keep ${scope.flag ?? 'it without a flag'}.`]),
      ...(sameSlugs(scope.metrics, now.metrics)
        ? []
        : [
            `The rollout of ${scope.slug} has started; keep it measured by ${scope.metrics.join(', ') || 'nothing of its own'}.`,
          ]),
    ]
  })
}

/** Which scopes a revision adds or removes, and which slices it moves between them. */
export function scopeChanges(
  before: Pick<RunState, 'slices' | 'scopes'>,
  revised: readonly Slice[],
  scopes: readonly Scope[],
) {
  const previous = (before.scopes ?? []).map(({ slug }) => slug)
  const next = scopes.map(({ slug }) => slug)
  const changes = {
    added: next.filter((slug) => !previous.includes(slug)),
    removed: previous.filter((slug) => !next.includes(slug)),
    slices: revised.flatMap(({ slug, scope = null }) => {
      const old = before.slices?.find((slice) => slice.slug === slug)
      return old && (old.scope ?? null) !== scope
        ? [{ slug, before: old.scope ?? null, after: scope }]
        : []
    }),
  }
  return Object.values(changes).some((list) => list.length) ? changes : null
}

/**
 * What a new version adds, removes and moves. A slice counts as moved only against the ones that
 * both versions have.
 */
export function sliceChanges(before: Slice[], revised: Slice[]) {
  const previous = slugs(before)
  const next = slugs(revised)
  const retainedBefore = previous.filter((slug) => next.includes(slug))
  const retainedAfter = next.filter((slug) => previous.includes(slug))
  return {
    added: next.filter((slug) => !previous.includes(slug)),
    removed: previous.filter((slug) => !next.includes(slug)),
    dependencies: retainedAfter.flatMap((slug) => {
      const oldNeeds = needs(before, previous.indexOf(slug))
      const newNeeds = needs(revised, next.indexOf(slug))
      return sameSlugs(oldNeeds, newNeeds) ? [] : [{ slug, before: oldNeeds, after: newNeeds }]
    }),
    moved: retainedAfter.filter((slug, index) => retainedBefore[index] !== slug),
  }
}
