// The person reads what a merge needs before they let a policy do it, and gives it by its name (#646).
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { configureFactory } from '../../measure/smoke/factory.js'
import { run } from '../../src/cli/run.js'
import { storedPolicy } from '../../src/policy/policy.js'
import { fixture } from '../factory/fixture.js'
import { refusedElsewhere } from '../helpers/elsewhere.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir } from '../helpers/temp.js'

const POINTS = ['--points', 'spec,result,ready,merge']
const REVIEW = ['--review', 'angles']
const MERGED = ['--until', 'merged', ...POINTS, ...REVIEW]

async function project(merging: object = {}) {
  const f = fixture()
  await configureFactory(f)
  for (const [key, value] of [
    ['review-model', 'fixture/reader'],
    ['review-minimum', '8'],
    ['review-angles', 'correctness,tests,security,simplicity'],
  ] as const)
    await f.scripted('config', 'set', key, value, '--user')
  const file = join(f.project, '..', 'feedback.json')
  f.env.WL_SMOKE_FEEDBACK = file
  writeFileSync(file, JSON.stringify({ merging }))
  const invoke = async (args: string[], line?: string, env: NodeJS.ProcessEnv = {}) => {
    const io = memoryIo(f.project, { ...f.env, ...env })
    const asked: string[] = []
    const code = await run(['policy', ...args], {
      ...io,
      ...(line === undefined
        ? {}
        : {
            confirm: async (question: string) => {
              asked.push(question)
              return line
            },
          }),
    })
    return { code, asked, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const grant = (args: string[], line?: string, env?: NodeJS.ProcessEnv) =>
    invoke(['grant', '--without-walls', ...args], line, env)
  return { ...f, invoke, grant, stored: () => storedPolicy(f.store, f.project) }
}

it.concurrent('shows what a merge needs before it asks, and grants only after a yes', async () => {
  const f = await project({ required: ['tests', 'types'], methods: ['squash'] })
  const conditions = `wl merges into main with nobody there, up to 3 changes a day.
  It needs   the 2 checks that the repository requires, passed on the exact commit
             a review from 4 angles, 8 or more in each
             its task still open, asking for the same
             a branch that has the last main
  It never   goes around a protected branch, or merges without a check
  It uses    squash
  After it   it waits for the pipeline of main. If that fails, it stops and prepares the way back
  To end it  wl policy revoke, or wl factory stop`
  const args = [...MERGED, '--merges', '3']
  await refusedElsewhere('policy/give 1', ['policy', 'grant', '--without-walls', ...args], {
    ...{ cwd: f.project, env: f.env },
  })
  const seen = await f.grant([...args, '--preview'])
  expect(seen.code, seen.err).toBe(0)
  expect(seen.out).toContain('Nothing is granted yet.')
  expect(seen.out).toContain(conditions)
  expect(f.stored()).toBeNull()

  const no = await f.grant(args, '')
  expect(no).toMatchObject({ code: 3, asked: ['Grant it? [y/N] '] })
  expect(no.out).toMatch(/^It ends at merged, on /)
  expect(no.out).toContain(conditions)
  // Said before the yes, because a new version can change it without a way to go on.
  expect(no.out).toContain('Experimental, so any new version can change it: merge.')
  expect(f.stored()).toBeNull()

  const yes = await f.grant(args, 'y')
  expect(yes.code, yes.err).toBe(0)
  expect(f.stored()).toMatchObject({
    until: 'ready',
    points: ['spec', 'result', 'ready'],
    merge: { limit: 3, conditions: conditions.split('\n') },
  })
  const shown = await f.invoke(['show'])
  expect(shown.out).toContain('Endpoint: merged.')
  expect(shown.out).toContain(conditions)
  expect(shown.out).toContain('Merged by the policy today: 0 of 3.')

  await f.scripted('config', 'set', 'policy-person', 'merge')
  expect((await f.invoke(['show'])).out).toContain('leave merge with a person')
  const kept = await f.grant(args, 'y')
  expect([kept.code, kept.err]).toEqual([3, expect.stringContaining('policy-person')])
})

it.concurrent('takes a merge only by its name, with a review by angles and a way that the host accepts', async () => {
  const f = await project({ methods: ['merge'] })
  const whole =
    'Merging needs --until merged or a later end, the points ready and merge by their names'
  for (const [args, message] of [
    [['--until', 'merged', '--points', 'spec,result,ready', ...REVIEW], whole],
    [['--until', 'ready', ...POINTS, ...REVIEW], whole],
    [['--until', 'merged', ...POINTS], whole],
    [['--until', 'merged', '--points', 'merge'], whole],
    [['--until', 'ready', '--points', 'ready', '--merges', '2'], 'belong to the point merge'],
    [['--until', 'ready', '--points', 'ready', '--revert'], 'belong to the point merge'],
    [['--points', 'rollout'], 'rollout stays with the person'],
  ] as const) {
    const { code, err } = await f.grant([...args], 'y')
    expect(code, args.join(' ')).not.toBe(0)
    expect(err, args.join(' ')).toContain(message)
  }
  await f.scripted('config', 'set', 'merge-method', 'squash')
  const { code, err } = await f.grant(MERGED, 'y')
  expect([code, err]).toEqual([3, expect.stringContaining('does not accept squash here')])
  expect(f.stored()).toBeNull()
  // Every other way to give a policy stops before the merge.
  await f.scripted('policy', 'grant', '--without-walls', '--preset', 'overnight')
  expect(f.stored()?.merge).toBeUndefined()
})

it.concurrent('takes no grant from a session until the person read it and answered', async () => {
  const f = await project()
  const home = tempDir()
  const session = { CLAUDE_CODE_SESSION_ID: 'fixture-main', CLAUDE_CONFIG_DIR: home }
  const said: object[] = []
  const says = (content: string, seconds: number) => {
    const timestamp = new Date(Date.now() + seconds * 1000).toISOString()
    said.push({ timestamp, type: 'user', message: { content } })
    const folder = f.project.replace(/[^a-zA-Z0-9]/g, '-')
    const file = join(home, 'projects', folder, 'fixture-main.jsonl')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, said.map((line) => `${JSON.stringify(line)}\n`).join(''))
  }
  says('Let wl merge alone.', -5)
  const unread = await f.grant(MERGED, undefined, session)
  expect([unread.code, unread.err]).toEqual([3, expect.stringContaining('Nobody has read')])
  const preview = await f.grant([...MERGED, '--preview'], undefined, session)
  expect(preview.code, preview.err).toBe(0)
  expect((await f.grant(MERGED, undefined, session)).code).toBe(3)
  expect(f.stored()).toBeNull()
  says('Yes, go ahead.', 1)
  const given = await f.grant(MERGED, undefined, session)
  expect(given.code, given.err).toBe(0)
  expect(f.stored()?.merge?.conditions.length).toBeGreaterThan(5)
})
