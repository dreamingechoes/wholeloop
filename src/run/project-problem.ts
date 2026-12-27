// A stop that any other task would have met too waits by itself (#549). Nobody can answer it in the
// task, and trying again at once would only repeat it, so each look comes later than the one before.
import type { AgentEnvironment } from '../agent/environment.js'
import { BASE_FAILS } from '../build/baseline.js'
import type { headlessStop } from '../contracts/headless.js'
import type { projectProblem } from '../contracts/project-problem.js'
import type { Value } from '../contracts/schema.js'
import type { ClientAdapter } from '../install/adapter.js'
import { pauseAfter } from '../shared/clock.js'
import type { RunEvent } from '../state/events.js'
import { resumeText } from './limit.js'

export type ProjectProblem = Value<typeof projectProblem>
type Stop = Value<typeof headlessStop>

/** Its own check of the base says otherwise by then, so the difference is in the task. */
const BASE_TRIES = 3

/**
 * What a client said, when it is about the client and not about the task: no sign-in, no quota or
 * no network. Undefined when it could be the task.
 */
export function clientProblem(
  { id, headless }: Pick<ClientAdapter, 'id' | 'headless'>,
  error: string,
  output: string,
): ProjectProblem | undefined {
  const found = headless.problem?.(error, output)
  return found && { client: id, ...found }
}

/** The environment of the turns did not start, which every other task would meet too (#609). */
export const environmentProblem = (
  environment: Pick<AgentEnvironment, 'location'> | null,
): ProjectProblem => ({
  kind: 'service',
  ...(environment ? { environment: environment.location } : {}),
})

/** The base fails its own checks, which every other task would meet too. */
export const baseProblem = (message: string): ProjectProblem | undefined =>
  message.startsWith(BASE_FAILS) ? { kind: 'base' } : undefined

/** Work was recorded after it, so the problem was no longer there. */
const worked = (event: RunEvent) =>
  !event.type.startsWith('headless.') && !event.type.startsWith('factory.')

/** The stops in a row for a problem of the project, the last one first. */
export function projectStops(events: readonly RunEvent[]) {
  const stops: { at: string; stop: Stop & { project: ProjectProblem } }[] = []
  for (const event of [...events].reverse()) {
    if (event.type === 'headless.stopped') {
      const { stop } = event
      if (!stop.project) break
      stops.push({ at: event.at, stop: { ...stop, project: stop.project } })
    } else if (event.type === 'headless.turn' ? event.turn.recorded.length : worked(event)) break
  }
  return stops
}

/** The stop with the moment of the next try, or the plain one when waiting would not help. */
export function untilSolved(
  stop: Stop,
  { slug, events, now }: { slug: string; events: readonly RunEvent[]; now: number },
): Stop {
  const { project, ...plain } = stop
  if (!project) return stop
  const before = projectStops(events).filter(
    ({ stop }) => stop.project.kind === project.kind,
  ).length
  if (project.kind === 'base' && before >= BASE_TRIES) return plain
  const until = project.until ? Date.parse(project.until) : 0
  const resumes = new Date(Math.max(until, now + pauseAfter(before + 1))).toISOString()
  return { ...stop, next: resumeText(slug, resumes), resumes }
}
