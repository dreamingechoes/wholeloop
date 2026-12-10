// Re-approval changes the plan ahead of the work. Started slices kept their order and the
// dependencies they were built against, and a drop stays in the record even when removed (#178).
import type { Slice } from '../state/events.js'
import type { RunState } from '../state/project.js'
import { needs, sliceRuns } from './initiative.js'

const slugs = (slices: readonly Slice[]) => slices.map((slice) => slice.slug)
const sameSlugs = (before: readonly string[], after: readonly string[]) =>
  before.length === after.length && before.every((slug) => after.includes(slug))

export function revisionProblems(
  initiative: RunState,
  revised: Slice[],
  runs: readonly RunState[],
): string[] {
  const before = initiative.slices ?? []
  const previous = slugs(before)
  const next = slugs(revised)
  const dropped = new Set(
    runs
      .filter((run) => run.partOf?.run === initiative.id && run.phase === 'dropped')
      .map((run) => run.slug),
  )
  const problems: string[] = []
  sliceRuns(initiative, runs).forEach(({ slice, run }, index) => {
    const { slug } = slice
    if (!run || run.phase === 'dropped') return
    const position = next.indexOf(slug)
    if (position === -1) {
      problems.push(`${slug} has already started; drop it with wl drop ${slug} first, or keep it.`)
      return
    }
    // Adding or removing another slice can change the number without moving this slice past
    // work that was listed alongside it. The dependencies, including the default, still hold.
    const wasAhead = previous
      .slice(0, index)
      .filter((name) => next.includes(name) && !dropped.has(name))
    const isAhead = next
      .slice(0, position)
      .filter((name) => previous.includes(name) && !dropped.has(name))
    if (!sameSlugs(wasAhead, isAhead))
      problems.push(
        `${slug} has already started; keep it in the same order as the other slices still listed.`,
      )
    if (!sameSlugs(needs(before, index), needs(revised, position)))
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
