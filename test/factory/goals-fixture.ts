// A factory with an agreed goal, whose scripted client leaves one number with each attempt (#606).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { configureFactory, type QUEUE } from '../../measure/smoke/factory.js'
import { findGoal } from '../../src/state/goals.js'
import { withLocationEnv } from '../../src/state/location.js'
import { listRuns } from '../../src/state/runs.js'
import { goalPath, openWorkFolder } from '../../src/workspace/paths.js'
import { GOAL } from '../goal/fixture.js'
import { type GoalParts, goalText } from '../goal/goal-text.js'
import { SPEC } from '../helpers/flow.js'
import { watchFixture } from './watch-fixture.js'

export interface Options {
  numbers?: string
  parts?: GoalParts
  queue?: readonly (typeof QUEUE)[number][]
  command?: string
  settings?: Record<string, string>
}

export async function goalFactory({
  numbers = '300,190',
  parts = {},
  queue = [],
  command = 'cat page-weight',
  settings = {},
}: Options = {}) {
  const f = watchFixture()
  writeFileSync(join(f.project, 'page-weight'), '412 KB\n')
  await f.scripted('config', 'bind', 'metric.page-weight', 'command', command)
  const file = await configureFactory(f, queue)
  await f.notifier()
  for (const [key, value] of Object.entries(settings))
    await f.scripted('config', 'set', key, value, '--user')
  const agree = async (changed: GoalParts = {}) => {
    withLocationEnv(f.env, () => {
      openWorkFolder(f.project, GOAL)
      writeFileSync(
        goalPath(f.project, GOAL),
        goalText({ guardrails: 'None', ...parts, ...changed }),
      )
    })
    await f.scripted('goal', 'check', GOAL)
    await f.scripted('goal', 'approve', GOAL)
  }
  await f.scripted('goal', 'start', GOAL, 'A lighter home')
  await agree()
  f.env.WHOLELOOP_TEST_RUN_NUMBERS = numbers
  f.env.WHOLELOOP_TEST_RUN_SPEC = SPEC.replace(/^slug: .+$/m, 'slug: <slug>').replace(
    '## Context',
    '## Expected gain\nSome KB.\n\n## Context',
  )
  const feedback = join(f.project, '..', 'feedback.json')
  f.env.WL_SMOKE_FEEDBACK = feedback
  const records = `${f.env.WL_SMOKE_PR}.items`
  const requests = () =>
    existsSync(records)
      ? readdirSync(records).map((name) => {
          const at = join(records, name)
          return { at, ...JSON.parse(readFileSync(at, 'utf8')) }
        })
      : []
  return {
    ...f,
    file,
    agree,
    host: (answer: object) => writeFileSync(feedback, JSON.stringify(answer)),
    grant: (...more: string[]) =>
      f.scripted(
        ...[
          'policy',
          'grant',
          '--without-walls',
          '--points',
          'spec,result',
          '--hours',
          '1,8',
          '--runs',
          '9',
        ],
        ...['--tokens', '90000,900000', ...more],
      ),
    attempts: () =>
      listRuns(f.store, { repo: f.project })
        .filter(({ goalOf }) => goalOf)
        .sort((a, b) => (a.goalOf?.at ?? '').localeCompare(b.goalOf?.at ?? '')),
    goal: () => findGoal(f.store, f.project, GOAL),
    says: () => f.scripted('goal', GOAL),
    pass: async (...more: string[]) =>
      JSON.parse(await f.scripted('factory', '--client', 'opencode', '--json', ...more)),
    /** What the person does with the only pull request that is open. */
    settle(state: 'MERGED' | 'CLOSED') {
      const { at, ...request } = requests().find((known) => known.state === 'OPEN') ?? {}
      if (!at) throw new Error('No pull request is open.')
      const head = f.git('rev-parse', request.head)
      if (state === 'MERGED') {
        f.git('switch', '--quiet', 'main')
        f.git('merge', '--quiet', '--ff-only', head)
        f.git('push', '--quiet', 'origin', `${head}:refs/heads/main`)
      }
      writeFileSync(
        at,
        JSON.stringify({
          ...{ ...request, state, isDraft: false, headRefOid: head },
          ...(state === 'MERGED'
            ? { mergedAt: new Date().toISOString(), mergeCommit: { oid: head } }
            : {}),
        }),
      )
    },
  }
}
