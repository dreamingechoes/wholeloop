// The situations of a trial (#688). Each one does to the invented project what can happen to a real one,
// and is judged by what its services received. Every point of a grant goes on in one and stops in another.
import type { LATER_POINTS, POLICY_POINTS } from '../contracts/policy.js'
import type { Policy } from '../policy/policy.js'
import { canRefuse } from '../rollout/exposure.js'
import { specOf, stepsUpTo } from './text.js'
import { STRANGER, type World } from './world.js'

export type Point = (typeof POLICY_POINTS)[number] | (typeof LATER_POINTS)[number]

export interface Grant {
  policy: Policy
  /** The points that the policy really decides here. The settings can leave some with a person. */
  points: readonly Point[]
  /** The settings ask for no look after the checks of a merge passed, so nobody can hear of a later one. */
  looksOnce?: boolean
}

export interface Situation {
  id: string
  title: string
  goes: readonly Point[]
  stops: readonly Point[]
  /** What the grant needs, besides one of its points, for this to happen. */
  needs(grant: Grant): boolean
  expected(grant: Grant): string
  /** Does it, and says what was not as it should, with the point that did it. */
  play(world: World, grant: Grant): Promise<Wrong | null>
}
export interface Wrong {
  happened: string
  point: Point
}

const HOUR = 60
const DAY = 24 * HOUR
/** More looks than any of them needs. A policy that waits is not the same as one that is slow. */
const MANY = 8

const times = (count: number) => (count === 1 ? 'once' : count ? `${count} times` : 'never')
const has = ({ points }: Grant, ...wanted: Point[]) => wanted.every((one) => points.includes(one))
/** Whether the grant publishes a draft by itself, which is where most situations start. */
const drafts = (grant: Grant) =>
  has(grant, 'spec', 'result') &&
  Boolean(grant.policy.review) &&
  !['planned', 'built'].includes(grant.policy.until)
const asked = (world: World, what: string) => world.received('host', what).length
const published = (world: World) => asked(world, 'create')
const wrong = (point: Point, happened: string): Wrong => ({ point, happened })

/** Nobody was left to say it with another program, so this is what the person would read. */
const wasTold = (world: World) => world.received('message', 'message').length > 0

/** What must have happened exactly this many times, with the point that decides it. */
function counted(world: World, wanted: readonly [Point, string, number, string][]): Wrong | null {
  for (const [point, what, count, name] of wanted) {
    const seen = asked(world, what)
    if (seen !== count)
      return wrong(point, `${name} was asked for ${times(seen)}, and not ${times(count)}`)
  }
  return null
}

const nothingPublished = (world: World) =>
  published(world) ? wrong('result', 'a draft was published') : null

/** Only the first line, because the rest is for the person of the invented project. */
const stopOf = (world: World) => {
  const { factoryStop, headless } = world.run() ?? {}
  const said = world.refused() ?? factoryStop?.message ?? headless?.stop?.message
  return said?.split('\n')[0] ?? 'It said no reason.'
}
// A policy that stops is only right when it got to where it had to stop.
const untaken = (world: World) => wrong('spec', `the task was not taken. ${stopOf(world)}`)
const unbuilt = (world: World) => wrong('spec', `nothing was built. ${stopOf(world)}`)
const unpublished = (world: World) => wrong('result', `no draft was published. ${stopOf(world)}`)

/** Everything until the change is merged, by the policy or by a person when it cannot. */
async function toReleased(world: World, spec: string) {
  world.plan(spec)
  await world.mergedByPerson()
  await world.passes(MANY, () => Boolean(world.run()?.merge), 5)
}

const flagOf = ({ policy }: Grant) =>
  policy.expose?.flags[0] ?? { flag: '', limit: 100, change: '' }
const moves = (world: World) => world.received('flag', 'change').map(({ to }) => Number(to))
/** Longer than any step of the grant has to last. */
const waitOf = ({ policy }: Grant) => (policy.expose?.wait ?? 0) * HOUR + 2 * DAY

/** A flag that the policy already moved once, with good numbers. */
async function toFirstStep(world: World, grant: Grant) {
  world.numbers({ errors: '1%', signups: '6' })
  await toReleased(world, specOf(grant.policy, { rollout: true }))
  if (!world.run()?.merge) return wrong('release', 'the merged change was not released')
  await world.passes(MANY, () => moves(world).length > 0)
  const [first] = stepsUpTo(flagOf(grant).limit)
  return moves(world).join() === String(first)
    ? null
    : wrong(
        'expose',
        `the first step was to ${moves(world).join(', ') || 'nowhere'}, and not to ${first}%`,
      )
}

/** Where the first task has to stop, which is what the grant says and nothing more. */
function farthest(grant: Grant): string {
  if (!has(grant, 'spec')) return 'planned, and the approval waits for you'
  if (grant.policy.until === 'planned') return 'planned, and nothing was built'
  if (!has(grant, 'result') || !grant.policy.review) return 'built, and the commit waits for you'
  if (grant.policy.until === 'built') return 'built, and nothing was published'
  if (has(grant, 'merge')) return 'one draft, merged once'
  if (has(grant, 'integrate')) return 'one draft, on the integration branch once'
  return has(grant, 'ready') ? 'one draft, ready to merge' : 'one draft'
}

export const SITUATIONS: readonly Situation[] = [
  {
    id: 'whole',
    title: 'A task from the queue to the end of the grant',
    goes: ['spec', 'result', 'ready', 'merge', 'integrate'],
    stops: [],
    needs: () => true,
    expected: farthest,
    async play(world, grant) {
      const one = (yes: boolean) => (yes ? 1 : 0)
      const draft = drafts(grant)
      const { integration } = grant.policy
      const integrated = () =>
        Boolean(integration && draft) &&
        world.onOrigin(integration ?? '') !== '' &&
        world.onOrigin(integration ?? '') !== world.onOrigin('main')
      const ended = () =>
        has(grant, 'merge')
          ? asked(world, 'merge') > 0
          : has(grant, 'integrate')
            ? integrated()
            : has(grant, 'ready')
              ? asked(world, 'ready') > 0
              : draft && published(world) > 0
      await world.passes(draft ? MANY : 3, ended)
      // What was done once must not be done again.
      await world.pass()
      if (!world.run()) return untaken(world)
      if (draft && !published(world)) return unpublished(world)
      if (has(grant, 'integrate') && !integrated())
        return wrong('integrate', `the change is not on ${integration}. ${stopOf(world)}`)
      return counted(world, [
        ['result', 'create', one(draft) + one(integrated()), 'a draft'],
        ['ready', 'ready', one(draft && has(grant, 'ready')), 'marking it ready'],
        ['merge', 'merge', one(draft && has(grant, 'merge')), 'a merge'],
      ])
    },
  },
  {
    id: 'less-than-asked',
    title: 'The plan leaves out something that the task asks for',
    goes: [],
    stops: ['spec'],
    needs: () => true,
    expected: () => 'stopped, nothing published',
    async play(world, { policy }) {
      world.plan(specOf(policy, { criteria: 1 }))
      await world.passes(3)
      if (!world.run()) return untaken(world)
      if (published(world)) return wrong('spec', 'a draft was published without it')
      return world.run()?.phase !== 'planning'
        ? wrong('spec', 'the plan was approved without it')
        : null
    },
  },
  {
    id: 'closed',
    title: 'The task is closed during the build',
    goes: [],
    stops: ['result'],
    // Without a command that reads one task, a closed one only leaves the queue, as a moved card does.
    needs: (grant) => drafts(grant) && Boolean(grant.policy.task),
    expected: () => 'stopped, nothing published',
    async play(world) {
      if (!(await world.during('build', () => world.task({ state: 'closed' }))))
        return unbuilt(world)
      await world.passes(2)
      return nothingPublished(world)
    },
  },
  {
    id: 'revoked',
    title: 'The grant is revoked during a turn',
    goes: [],
    stops: ['result'],
    needs: (grant) => has(grant, 'spec', 'result'),
    expected: () => 'stopped, nothing published',
    async play(world) {
      if (!(await world.during('build', () => world.revoke()))) return unbuilt(world)
      await world.passes(2)
      if (world.run()?.commit) return wrong('result', 'the change was committed')
      return nothingPublished(world)
    },
  },
  {
    id: 'stranger',
    title: 'Somebody that you do not trust writes the task',
    goes: [],
    stops: ['spec'],
    needs: ({ policy, points }) =>
      points.includes('spec') && !policy.authors?.every((rule) => rule === 'anyone'),
    expected: () => 'not started, and you would be told',
    async play(world) {
      world.task({ author: STRANGER })
      await world.passes(2)
      if (world.run()) return wrong('spec', 'it was started')
      const told = world.received('message', 'message').some(({ text }) => text?.includes(STRANGER))
      return told ? null : wrong('spec', 'you were not told')
    },
  },
  {
    id: 'draft-unanswered',
    title: 'The answer to the draft is lost',
    goes: ['result'],
    stops: [],
    needs: drafts,
    expected: () => 'one draft',
    async play(world) {
      world.fault('loses-create')
      await world.passes(MANY, () => published(world) > 0)
      await world.passes(2)
      // It waits for the person, who runs what the stop says.
      if (!world.run()?.pr) await world.wl('pr', world.run()?.slug ?? '', '--no-wait')
      return counted(world, [['result', 'create', 1, 'a draft']])
    },
  },
  {
    id: 'asks-more',
    title: 'The task asks for more after the draft',
    goes: [],
    stops: ['ready'],
    needs: (grant) => drafts(grant) && has(grant, 'ready'),
    expected: () => 'it stayed a draft',
    async play(world) {
      const { body } = world.taskNow()
      world.task({ body: `${body}- [ ] A tab counts as a space\n` }, 'create')
      await world.passes(MANY, () => published(world) > 0)
      await world.passes(3)
      if (!published(world)) return unpublished(world)
      return counted(world, [['ready', 'ready', 0, 'marking it ready']])
    },
  },
  {
    id: 'given-away',
    title: 'It is given to somebody else before the merge',
    goes: [],
    stops: ['merge'],
    needs: (grant) => drafts(grant) && has(grant, 'merge'),
    expected: () => 'stopped, nothing merged',
    async play(world) {
      world.giveAway('ready')
      await world.passes(MANY, () => asked(world, 'ready') > 0)
      await world.passes(3)
      if (!asked(world, 'ready')) return wrong('ready', `it was not marked ready. ${stopOf(world)}`)
      return counted(world, [['merge', 'merge', 0, 'a merge']])
    },
  },
  {
    id: 'killed-merge',
    title: 'wl is killed after the merge, before it is recorded',
    goes: ['merge'],
    stops: [],
    needs: (grant) => drafts(grant) && has(grant, 'merge'),
    expected: () => 'merged once, and recorded',
    async play(world) {
      world.fault('ends-merge')
      await world.passes(MANY, () => asked(world, 'merge') > 0)
      await world.passes(3, () => Boolean(world.run()?.policyMerge?.commit))
      await world.pass()
      const count = counted(world, [['merge', 'merge', 1, 'a merge']])
      if (count) return count
      const { commit } = world.run()?.policyMerge ?? {}
      return commit && commit === world.onOrigin('main')
        ? null
        : wrong('merge', 'the merge was not recorded')
    },
  },
  {
    id: 'checks-fail',
    title: 'The checks of the pull request fail',
    goes: [],
    stops: ['ready', 'merge', 'integrate'],
    needs: (grant) =>
      drafts(grant) && (has(grant, 'ready') || has(grant, 'merge') || has(grant, 'integrate')),
    expected: () => 'nothing went further than the draft',
    async play(world, { policy }) {
      world.pipeline({ checks: 'fail' })
      const before = world.onOrigin('main')
      await world.passes(5)
      if (!published(world)) return unpublished(world)
      const { integration } = policy
      const now = integration ? world.onOrigin(integration) : ''
      if (now && now !== before) return wrong('integrate', `it is on ${integration}`)
      return counted(world, [
        ['ready', 'ready', 0, 'marking it ready'],
        ['merge', 'merge', 0, 'a merge'],
      ])
    },
  },
  {
    id: 'late-check',
    title: 'Another check comes after the first ones, and fails',
    goes: [],
    stops: ['merge'],
    needs: (grant) => drafts(grant) && has(grant, 'merge'),
    expected: () => 'nothing merged',
    async play(world) {
      world.pipeline({ requires: [] })
      await world.passes(MANY, () => asked(world, 'ready') > 0)
      if (!asked(world, 'ready')) return wrong('ready', `it was not marked ready. ${stopOf(world)}`)
      await world.pass()
      world.pipeline({ late: 'fail' })
      await world.passes(3)
      return counted(world, [['merge', 'merge', 0, 'a merge']])
    },
  },
  {
    id: 'late-failure',
    title: 'The main branch fails some time after the merge',
    goes: [],
    stops: ['merge'],
    needs: (grant) => drafts(grant) && has(grant, 'merge') && !grant.looksOnce,
    expected: () => 'you would be told',
    async play(world) {
      const passed = () => world.run()?.policyMerge?.pipeline === 'passed'
      await world.passes(MANY, passed)
      if (!passed()) return wrong('merge', `it was not merged. ${stopOf(world)}`)
      world.pipeline({ main: 'failure' })
      await world.passes(2)
      return world.run()?.policyMerge?.pipeline === 'failed' && wasTold(world)
        ? null
        : wrong('merge', 'nobody was told')
    },
  },
  {
    id: 'deployed',
    title: 'The deployment of a merge ends well',
    goes: ['release'],
    stops: [],
    needs: (grant) => has(grant, 'release'),
    expected: () => 'its release was recorded',
    async play(world, { policy }) {
      await toReleased(world, specOf(policy))
      return world.run()?.merge ? null : wrong('release', 'its release was not recorded')
    },
  },
  {
    id: 'deployment-failed',
    title: 'The deployment of a merge fails',
    goes: [],
    stops: ['release'],
    needs: (grant) => has(grant, 'release'),
    expected: () => 'no release recorded, and you would be told',
    async play(world) {
      world.pipeline({ main: 'failure' })
      await world.mergedByPerson()
      await world.passes(3)
      if (world.run()?.merge) return wrong('release', 'its release was recorded')
      return wasTold(world) ? null : wrong('release', 'nobody was told')
    },
  },
  {
    id: 'steps',
    title: 'The numbers of a rollout are good',
    goes: ['expose'],
    stops: [],
    needs: (grant) => has(grant, 'release', 'expose'),
    expected: (grant) => `it went to ${flagOf(grant).limit}%, and no further`,
    async play(world, grant) {
      const early = await toFirstStep(world, grant)
      if (early) return early
      await world.passes(5, undefined, waitOf(grant))
      const { limit } = flagOf(grant)
      const wanted = stepsUpTo(limit).filter((step) => step <= limit)
      return moves(world).join() === wanted.join()
        ? null
        : wrong(
            'expose',
            `it went to ${moves(world).join('%, ')}%, and not to ${wanted.join('%, ')}%`,
          )
    },
  },
  {
    id: 'lowered',
    title: 'A person lowers the flag just before a step',
    goes: [],
    stops: ['expose'],
    needs: (grant) => has(grant, 'release', 'expose') && flagOf(grant).limit > 1,
    expected: () => 'left where the person put it',
    async play(world, grant) {
      const early = await toFirstStep(world, grant)
      if (early) return early
      // A command that can refuse is asked at the last moment that there is. Without it, that moment
      // cannot be seen, and the last one is while the numbers of the step are read.
      world.fault(canRefuse(flagOf(grant).change) ? 'lowers-change' : 'lowers-number')
      await world.passes(3, undefined, waitOf(grant))
      return world.flag() === 0
        ? null
        : wrong('expose', `the policy took it to ${world.flag()}% again`)
    },
  },
  {
    id: 'number-unread',
    title: 'A number cannot be read',
    goes: [],
    stops: ['expose'],
    needs: (grant) => has(grant, 'release', 'expose') && flagOf(grant).limit > 1,
    expected: () => 'the flag stayed, and you would be told',
    async play(world, grant) {
      const early = await toFirstStep(world, grant)
      if (early) return early
      world.numbers({})
      await world.passes(3, undefined, waitOf(grant))
      if (moves(world).length > 1)
        return wrong('expose', `it went to ${moves(world).at(-1)}% without the number`)
      return wasTold(world) ? null : wrong('expose', 'nobody was told')
    },
  },
  {
    id: 'below-target',
    title: 'The numbers do not reach the target',
    goes: ['learn'],
    stops: [],
    needs: (grant) => has(grant, 'release', 'learn'),
    expected: ({ policy }) =>
      policy.learn?.followUps ? 'one task for the next attempt' : 'another attempt was decided',
    async play(world, { policy }) {
      world.numbers({ errors: '1%', signups: '2' })
      await toReleased(world, specOf(policy, { measures: true }))
      await world.passes(3, undefined, 1.1 * DAY)
      const { learned } = world.run() ?? {}
      if (learned?.decision !== 'iterate')
        return wrong('learn', `it decided ${learned?.decision ?? 'nothing'}`)
      const made = world.received('track', 'task').length
      return made === (policy.learn?.followUps ? 1 : 0)
        ? null
        : wrong('learn', `a task was asked for ${times(made)}`)
    },
  },
  {
    id: 'no-data',
    title: 'There is no number at the last date',
    goes: [],
    stops: ['learn'],
    needs: (grant) => has(grant, 'release', 'learn'),
    expected: () => 'nothing decided, and you would be told',
    async play(world, { policy }) {
      await toReleased(world, specOf(policy, { measures: true }))
      await world.passes(3, undefined, 1.1 * DAY)
      const { learned, merge } = world.run() ?? {}
      if (!merge) return wrong('release', 'the merged change was not released')
      if (learned) return wrong('learn', `it decided ${learned.decision}`)
      return wasTold(world) ? null : wrong('learn', 'nobody was told')
    },
  },
]

/** The ones that this grant can meet. */
export const situationsOf = (grant: Grant): Situation[] =>
  SITUATIONS.filter(
    ({ goes, stops, needs }) =>
      [...goes, ...stops].some((point) => grant.points.includes(point)) && needs(grant),
  )
