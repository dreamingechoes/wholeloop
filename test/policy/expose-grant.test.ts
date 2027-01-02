// The person reads the commands that change what users see, and nothing else runs (#647).
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { storedPolicy } from '../../src/policy/policy.js'
import { windowHours } from '../../src/rollout/window.js'
import { fixture } from '../factory/fixture.js'
import { memoryIo } from '../helpers/io.js'

async function project() {
  const f = fixture()
  const invoke = async (args: string[], line = 'y') => {
    const io = memoryIo(f.project, f.env)
    const code = await run(args, { ...io, confirm: async () => line })
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const bind = (change: string, name = 'search') =>
    invoke([
      ...['config', 'bind', `flag.${name}`, 'command', 'echo 10%', '--change', change, '--user'],
    ])
  return { ...f, invoke, bind, stored: () => storedPolicy(f.store, f.project) }
}
const EXPOSED = [
  'policy',
  'grant',
  '--without-walls',
  '--until',
  'exposed',
  '--points',
  'release,expose',
]

it('shows each command and its most before it asks, and keeps them', async () => {
  const f = await project()
  await f.bind('echo {flag} {percent}')
  const args = [...EXPOSED, '--expose', 'search=50']
  const no = await f.invoke(args, 'n')
  expect([no.code, f.stored()]).toEqual([3, null])
  for (const line of [
    'wl records the release of what you merged, with its notes.',
    'wl moves flag.search with nobody there, up to 50%.',
    '  It runs    echo search 50',
    '  It reads   echo 10%',
    'lasts 24 hours or the window of its numbers',
    'Harm       takes it back at once',
  ])
    expect(no.out).toContain(line)
  expect((await f.invoke(args)).code).toBe(0)
  expect(f.stored()?.expose?.flags).toEqual([
    { flag: 'flag.search', limit: 50, read: 'echo 10%', change: 'echo {flag} {percent}' },
  ])
  const shown = await f.invoke(['policy', 'show'])
  expect(shown.out).toContain('Endpoint: exposed. Points: release, expose.')
  await f.invoke(['config', 'set', 'policy-person', 'expose'])
  expect((await f.invoke(['policy', 'show'])).out).toContain('Practical endpoint: released')
  expect((await f.invoke(args)).err).toContain('policy-person')
})

it('says which commands can refuse a change that comes too late', async () => {
  const f = await project()
  await f.bind('echo {flag} {percent}')
  await f.bind('echo {flag} {percent} --only-from {from}', 'cart')
  const shown = await f.invoke([...EXPOSED, '--expose', 'search=50,cart=50', '--preview'])
  expect(shown.out).toMatch(/echo search 50\n +With \{from\} in it, it could refuse/)
  expect(shown.out).toMatch(/--only-from \{from\}\n +It can refuse when somebody moved it/)
  const doctor = (await f.invoke(['doctor', '--all'])).out
  expect(doctor).toMatch(/flag\.cart +its change can refuse when somebody moved it/)
  expect(doctor).toMatch(
    /· flag\.search +its change goes on when somebody moved it\. With \{from\}/,
  )
})

it('refuses what it could not do, or what nobody named', async () => {
  const f = await project()
  await f.bind('Set {flag} to {percent}% in the dashboard')
  await f.invoke(['config', 'bind', 'flag.people', 'person', 'the dashboard', '--user'])
  const points = 'Releasing needs --until released'
  for (const [args, message] of [
    [[...EXPOSED, '--expose', 'search=50'], 'is not a command that wl can run'],
    [[...EXPOSED, '--expose', 'people=50'], 'No command reads flag.people here'],
    [[...EXPOSED, '--expose', 'missing=50'], 'No command reads flag.missing here'],
    [[...EXPOSED, '--expose', 'search'], 'from 1 to 100'],
    [[...EXPOSED, '--expose', 'search=101'], 'from 1 to 100'],
    [EXPOSED, 'Name each flag'],
    [['policy', 'grant', '--without-walls', '--until', 'exposed', '--points', 'expose'], points],
    [
      ['policy', 'grant', '--without-walls', '--until', 'ready', '--points', 'ready,release'],
      points,
    ],
    [
      [
        'policy',
        'grant',
        '--without-walls',
        '--until',
        'released',
        '--points',
        'release',
        '--expose',
        'a=5',
      ],
      points,
    ],
  ] as const) {
    const { code, err } = await f.invoke([...args])
    expect(code, args.join(' ')).not.toBe(0)
    expect(err, args.join(' ')).toContain(message)
  }
  expect(f.stored()).toBeNull()
})

it('says how it decides after a release, and grants it only by its name', async () => {
  const f = await project()
  const learned = [
    'policy',
    'grant',
    '--without-walls',
    '--until',
    'learned',
    '--points',
    'release,learn',
  ]
  const needs = 'Deciding after a release needs --until learned'
  for (const [args, message] of [
    [
      ['policy', 'grant', '--without-walls', '--until', 'released', '--points', 'release,learn'],
      needs,
    ],
    [
      [
        'policy',
        'grant',
        '--without-walls',
        '--until',
        'released',
        '--points',
        'release',
        '--follow-ups',
      ],
      needs,
    ],
    [
      ['policy', 'grant', '--without-walls', '--until', 'learned', '--points', 'learn'],
      'the points release and learn',
    ],
    [[...learned, '--iterations', '0'], 'iterations'],
  ] as const) {
    const { code, err } = await f.invoke([...args])
    expect(code, args.join(' ')).toBe(2)
    expect(err, args.join(' ')).toContain(message)
  }
  const shown = await f.invoke([...learned, '--preview'])
  expect(shown.out).toContain('Remove     when a guardrail is crossed')
  expect(shown.out).toContain('Next task  stays as a proposal')
  expect(f.stored()).toBeNull()
  expect((await f.invoke([...learned, '--follow-ups'])).code).toBe(0)
  expect(f.stored()?.learn).toMatchObject({ iterations: 2, followUps: true })
  expect((await f.invoke(['policy', 'show'])).out).toContain(
    'Endpoint: learned. Points: release, learn.',
  )
})

it.each([
  ['one day', 24],
  ['7 days', 168],
  ['the last 36 hours', 36],
  ['a week', 168],
  ['rolling 30-day window', 720],
  ['per week', 168],
  ['each release', null],
  ['', null],
])('reads how long a window of %s is', (text, hours) => {
  expect(windowHours(text)).toBe(hours)
})
