// What the factory of a project did in the last day, what stopped it and how much it may still use
// (#600). The lines are those of wl status.
import {
  duration,
  escalationsOf,
  openRuns,
  takenByFactory,
  watchLines,
} from '../factory/escalation.js'
import { goalUseLine, goalUseOf } from '../goal/grant.js'
import { tell } from '../log/story.js'
import { tokensHeld, tokensWord } from '../policy/limits.js'
import { DAY, endOf, laterPoints, type Policy, policySummary, usageFor } from '../policy/policy.js'
import type { RunEvent } from '../state/events.js'
import { factoryStanding } from '../state/factory.js'
import type { RunState } from '../state/run-state.js'
import { serviceLines, serviceStanding } from '../state/service.js'
import { oneLine } from '../status/attention.js'
import type { ViewFactory } from './report.js'

function limitsOf(
  policy: Policy,
  { root, store }: { root: string; store: string },
  env: NodeJS.ProcessEnv,
  now: number,
) {
  const { day } = usageFor(policy, store, env, undefined, now)
  const tokens = tokensHeld({ root, store, env }, policy)
  const held = 'held'
  return [
    { name: 'tasks' as const, used: day.runs, limit: policy.runs, held },
    {
      name: 'output tokens' as const,
      used: day.tokens,
      limit: policy.tokens.day,
      held: tokensWord(tokens),
    },
    { name: 'seconds' as const, used: day.seconds, limit: policy.seconds.day, held },
  ]
}

/**
 * The factory of one project, or null when it never had one. What cannot be read is said in it, and
 * does not take the page away.
 */
export function factoryOf(
  { root, store }: { root: string; store: string },
  project: string,
  runs: readonly { run: RunState; events: readonly RunEvent[] }[],
  env: NodeJS.ProcessEnv,
  now: number,
): ViewFactory | null {
  const since = new Date(now - DAY).toISOString()
  const empty: ViewFactory = {
    ...{ project, running: false, standing: [], since, did: [], stopped: [], limits: [] },
  }
  try {
    const factory = factoryStanding(store, root)
    const { policy, active, warning } = policySummary(store, root, now)
    if (!factory && !policy) return null
    const service = serviceStanding(store, root)
    const watching = factory && factory.phase !== 'stopped' && !factory.watch?.stale
    const taken = runs.filter(({ run }) => takenByFactory(run))
    return {
      ...empty,
      running: Boolean(watching),
      standing: [
        ...(factory
          ? [`Factory ${factory.phase}.${factory.message ? ` ${factory.message}` : ''}`]
          : ['The factory never ran here.']),
        ...watchLines(factory),
        ...serviceLines(service, factory?.phase === 'stopping'),
      ],
      did: taken
        .flatMap(({ run, events }) => tell(events, { slug: run.slug, all: false, since }))
        .map(({ at, slug, text, short }) => ({ at, slug, text: oneLine(short ?? text, 240).line }))
        .sort((a, b) => a.at.localeCompare(b.at)),
      turns: taken
        .flatMap(({ run }) =>
          (run.headless?.turns ?? [])
            .filter(({ at, seconds }) => Date.parse(at) + seconds * 1000 >= now - DAY)
            .map(({ at, step, review, seconds }) => ({
              ...{ at, slug: run.slug, seconds },
              // No model works on the pull request, so a turn there only follows the build.
              step: review ? ('review' as const) : step === 'plan' ? step : ('build' as const),
            })),
        )
        .sort((a, b) => a.at.localeCompare(b.at)),
      stopped: escalationsOf(store, openRuns(store, root), now)
        .filter(({ ended }) => !ended)
        .map(({ slug, message, waited, next }) => ({
          slug,
          text: `${oneLine(message, 240).line} (waiting for ${duration(waited)})`,
          next,
        })),
      limits: policy && active ? limitsOf(policy, { root, store }, env, now) : [],
      ...(policy
        ? {
            policy: {
              active,
              expiresAt: policy.expiresAt,
              until: endOf(policy),
              points: [...policy.points, ...laterPoints(policy)],
              kinds: policy.kinds,
              ...(policy.withoutWalls ? { withoutWalls: true as const } : {}),
              ...(policy.goals
                ? {
                    goals: policy.goals.map((granted) =>
                      goalUseLine(goalUseOf({ root, store }, granted, now)),
                    ),
                  }
                : {}),
              ...(warning ? { warning } : {}),
            },
          }
        : {}),
    }
  } catch (error) {
    return { ...empty, problem: `It could not be read: ${(error as Error).message}` }
  }
}
