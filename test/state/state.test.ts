import { appendFileSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run as runCli } from '../../src/cli/run.js'
import { systemClock } from '../../src/shared/clock.js'
import type { NewEvent, RunEvent } from '../../src/state/events.js'
import { storeRoot } from '../../src/state/location.js'
import { projectRun } from '../../src/state/project.js'
import { describe as describeRun, statusRuns } from '../../src/state/status.js'
import { appendEvent, newRunId, readRepos, readRun, registerRepo } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 10, minute))

describe('store location', () => {
  it.each([
    [{ WHOLELOOP_HOME: '/custom', HOME: '/h' }, 'darwin', '/custom'],
    [{ HOME: '/h' }, 'darwin', '/h/Library/Application Support/wholeloop'],
    [{ HOME: '/h' }, 'linux', '/h/.local/state/wholeloop'],
    [{ HOME: '/h', XDG_STATE_HOME: '/xdg' }, 'linux', '/xdg/wholeloop'],
    [{ HOME: '/h', XDG_STATE_HOME: '' }, 'linux', '/h/.local/state/wholeloop'],
  ] as const)('%j on %s resolves to %s', (env, platform, expected) => {
    expect(storeRoot({ ...env }, platform)).toBe(expected)
  })

  it('asks for WHOLELOOP_HOME when there is no home directory', () => {
    expect(() => storeRoot({}, 'linux')).toThrow('set WHOLELOOP_HOME')
  })
})

const everyEvent: NewEvent[] = [
  { type: 'plan.started', slug: 'tidy-titles' },
  { type: 'plan.approved', hash: 'abc' },
  { type: 'build.started', branch: 'wl/tidy-titles', base: 'b1', limit: 3 },
  {
    type: 'check.recorded',
    attempt: 1,
    passed: true,
    tree: 't1',
    checks: [{ name: 'test', passed: true }],
  },
  { type: 'build.committed', commit: 'c1' },
  { type: 'pr.opened', url: 'https://example.invalid/pr/1', number: 1 },
]

describe('event log', () => {
  it('round-trips every event type with schema, time, run and repository filled in', () => {
    const store = tempDir()
    everyEvent.forEach((event, index) => {
      appendEvent(store, 'run-1', '/repo', event, at(index))
    })
    const events = readRun(store, 'run-1')
    expect(events.map((event) => event.type)).toEqual(everyEvent.map((event) => event.type))
    expect(events[2]).toEqual({
      schema: 'wholeloop/event@2',
      at: at(2).toISOString(),
      run: 'run-1',
      repo: '/repo',
      type: 'build.started',
      branch: 'wl/tidy-titles',
      base: 'b1',
      limit: 3,
    })
  })

  it('ignores a truncated final line and keeps every earlier event', () => {
    const store = tempDir()
    appendEvent(store, 'run-1', '/repo', everyEvent[0] as NewEvent)
    appendFileSync(join(store, 'runs', 'run-1', 'events.jsonl'), '{"schema":"wholeloop/ev')
    expect(readRun(store, 'run-1')).toHaveLength(1)
  })

  it('returns no events for an unknown run', () => {
    expect(readRun(tempDir(), 'nope')).toEqual([])
  })

  it('gives each run of the same slug its own id', () => {
    expect(newRunId('tidy-titles')).toMatch(/^tidy-titles-[0-9a-f]{6}$/)
    expect(newRunId('a')).not.toBe(newRunId('a'))
  })

  it('registers each repository once, keeping the latest use', () => {
    const store = tempDir()
    registerRepo(store, '/b', null, at(1))
    registerRepo(store, '/a', 'git@example.invalid:a.git', at(2))
    registerRepo(store, '/b', null, at(3))
    expect(readRepos(store)).toEqual([
      { path: '/a', remote: 'git@example.invalid:a.git', lastUsed: at(2).toISOString() },
      { path: '/b', remote: null, lastUsed: at(3).toISOString() },
    ])
    expect(JSON.parse(readFileSync(join(store, 'repos.json'), 'utf8')).schema).toBe(
      'wholeloop/repos@1',
    )
  })
})

const events = (...types: NewEvent[]): RunEvent[] =>
  types.map((event, index) => ({
    schema: 'wholeloop/event@1',
    at: at(index).toISOString(),
    run: 'run-1',
    repo: '/repo',
    ...event,
  })) as RunEvent[]
const started: NewEvent = { type: 'plan.started', slug: 'tidy-titles' }
const approved: NewEvent = { type: 'plan.approved', hash: 'h' }
const building: NewEvent = { type: 'build.started', branch: 'wl/tidy-titles', base: 'b', limit: 2 }
const check = (attempt: number, passed: boolean): NewEvent => ({
  type: 'check.recorded',
  attempt,
  passed,
  tree: `t${attempt}`,
  checks: [{ name: 'test', passed }],
})

describe('projectRun', () => {
  it.each([
    ['planning', [started]],
    ['approved', [started, approved]],
    ['building', [started, approved, building]],
    ['building', [started, approved, building, check(1, false)]],
    ['building', [started, approved, building, check(1, false), check(2, true)]],
    ['blocked', [started, approved, building, check(1, false), check(2, false)]],
    [
      'committed',
      [started, approved, building, check(1, true), { type: 'build.committed', commit: 'c' }],
    ],
    [
      'in review',
      [
        started,
        approved,
        building,
        check(1, true),
        { type: 'build.committed', commit: 'c' },
        { type: 'pr.opened', url: 'u', number: 2 },
      ],
    ],
    // Raising the limit unblocks the run.
    [
      'building',
      [
        started,
        approved,
        building,
        check(1, false),
        check(2, false),
        { ...building, limit: 4 } as NewEvent,
      ],
    ],
  ] as const)('derives %s', (phase, sequence) => {
    expect(projectRun(events(...(sequence as readonly NewEvent[])))?.phase).toBe(phase)
  })

  it('needs plan.started first', () => {
    expect(projectRun([])).toBeNull()
    expect(projectRun(events(approved))).toBeNull()
  })

  it.each([
    ['before a commit', [], 'building'],
    ['after a commit', [{ type: 'build.committed', commit: 'c' }], 'approved'],
  ] as const)('projects a spec approved again %s', (_when, tail, phase) => {
    const state = projectRun(
      events(started, approved, building, check(1, true), ...tail, {
        type: 'plan.approved',
        hash: 'new',
      }),
    )
    expect(state).toMatchObject({ phase, specHash: 'new', attempts: 1, limit: 2 })
  })

  it('keeps attempts, the last check and the latest time', () => {
    const state = projectRun(events(started, approved, building, check(1, false), check(2, true)))
    expect(state).toMatchObject({
      attempts: 2,
      limit: 2,
      lastCheck: { attempt: 2, passed: true },
      updatedAt: at(4).toISOString(),
    })
  })
})

describe('wl status', () => {
  const setup = () => {
    const store = tempDir()
    const alpha = tempRepo()
    const beta = tempRepo()
    const missing = join(tempDir(), 'gone')
    const add = (repo: string, slug: string, extra: NewEvent[], minute: number) => {
      const id = `${slug}-000000`
      ;[{ type: 'plan.started', slug } as NewEvent, ...extra].forEach((event, index) => {
        appendEvent(store, id, repo, event, at(minute + index))
      })
    }
    add(alpha, 'tidy-titles', [approved, building, check(1, false)], 0)
    add(alpha, 'csv-export', [approved], 10)
    add(beta, 'dark-mode', [], 20)
    add(missing, 'old-work', [], 30)
    return { store, alpha, beta, env: { WHOLELOOP_HOME: store, HOME: '/nonexistent' } }
  }

  it('lists the runs of the current repository, most recent first', async () => {
    const { alpha, env } = setup()
    const io = { ...memoryIo(alpha, env), clock: { ...systemClock, now: () => at(20).getTime() } }
    expect(await runCli(['status'], io)).toBe(0)
    expect(io.stdout.join('\n').split('\n')).toEqual([
      'csv-export   approved  ready to build: /wl-build csv-export (for 9m)',
      'tidy-titles  building  attempt 1 of 2, test failing (for 17m)',
    ])
  })

  it('keeps one short line however many checks the person made, and tells them by name', async () => {
    const { alpha, store, env } = setup()
    const seen = (from: number, to: number) => {
      for (let index = from; index < to; index++)
        appendEvent(
          store,
          'csv-export-000000',
          alpha,
          {
            type: 'criterion.confirmed',
            confirmation: {
              criterion: `Column ${index} is right`,
              note: 'Seen.',
              met: index !== 1,
              evidence: 'checked by the person',
              heard: 'yes',
            },
          },
          at(12),
        )
    }
    const status = async (...args: string[]) => {
      const io = { ...memoryIo(alpha, env), clock: { ...systemClock, now: () => at(20).getTime() } }
      expect(await runCli(['status', ...args], io)).toBe(0)
      return io.stdout.join('\n')
    }
    seen(0, 1)
    const one = (await status()).split('\n')[0] ?? ''
    seen(1, 40)
    const all = await status()
    const forty = all.split('\n')[0] ?? ''
    expect(one).toContain('1 checked by the person')
    expect(forty).toContain('40 checked by the person, 1 not met')
    expect(forty.length - one.length).toBeLessThan(20)
    expect(all).not.toContain('Column')
    const named = await status('csv-export')
    expect(named).toContain('Checked by the person: Column 1 is right (not met). Seen.')
    expect(named.match(/Checked by the person/g)).toHaveLength(40)
    expect(JSON.parse(await status('--json')).runs[0].confirmations).toHaveLength(40)
  })

  it('groups every repository with --all and marks a missing one', async () => {
    const { alpha, beta, env } = setup()
    const io = memoryIo(alpha, env)
    expect(await runCli(['status', '--all'], io)).toBe(0)
    const text = io.stdout.join('\n')
    expect(text).toContain(`${beta}\n  dark-mode    planning  spec in progress`)
    expect(text).toContain(`${alpha}\n  csv-export`)
    expect(text).toMatch(/old-work +missing +repository not found/)
    expect(text.indexOf('old-work')).toBeGreaterThan(text.indexOf('dark-mode'))
  })

  it.each([0, 1, 2])('keeps %i earlier runs in --all and JSON', async (count) => {
    const { alpha, beta, store, env } = setup()
    for (let index = 0; index < count; index += 1) {
      const id = `csv-export-earlier-${index}`
      appendEvent(store, id, alpha, { type: 'plan.started', slug: 'csv-export' }, at(1 + index * 2))
      appendEvent(
        store,
        id,
        alpha,
        {
          type: 'pr.opened',
          url: `https://example.invalid/pr/${index + 1}`,
          number: index + 1,
        },
        at(2 + index * 2),
      )
    }
    appendEvent(
      store,
      'csv-export-in-beta',
      beta,
      { type: 'plan.started', slug: 'csv-export' },
      at(24),
    )
    const current = memoryIo(alpha, env)
    expect(await runCli(['status'], current)).toBe(0)
    expect(current.stdout.join('\n').match(/^csv-export.*$/gm)).toEqual([
      expect.stringMatching(
        /^csv-export {3}approved {2}ready to build: \/wl-build csv-export \(for /,
      ),
    ])
    const summary = `${count} earlier runs replaced by later ones: wl status --all lists them.`
    if (count) expect(current.stdout.at(-1)).toBe(summary)
    else expect(current.stdout.join('\n')).not.toContain('earlier runs')

    const history = memoryIo(alpha, env)
    expect(await runCli(['status', '--all'], history)).toBe(0)
    expect(history.stdout.join('\n').match(/^ {2}csv-export.*$/gm)).toHaveLength(count + 2)
    expect(history.stdout.join('\n')).not.toContain('earlier runs')

    for (const flags of [[], ['--all']]) {
      const json = memoryIo(alpha, env)
      expect(await runCli(['status', '--json', ...flags], json)).toBe(0)
      const { runs } = JSON.parse(json.stdout.join('')) as {
        runs: { id: string; slug: string; replaced?: boolean }[]
      }
      const exported = runs.filter((run) => run.slug === 'csv-export')
      expect(exported).toHaveLength(count + 1 + flags.length)
      expect(
        exported
          .filter((run) => run.replaced)
          .map((run) => run.id)
          .sort(),
      ).toEqual(Array.from({ length: count }, (_unused, index) => `csv-export-earlier-${index}`))
    }
  })

  it('prints wholeloop/status@2 with every field skills and apps rely on', async () => {
    const { alpha, env } = setup()
    const io = memoryIo(alpha, env)
    await runCli(['status', '--json'], io)
    const payload = JSON.parse(io.stdout.join(''))
    expect(payload.schema).toBe('wholeloop/status@2')
    expect(payload.scope).toBe('repository')
    // A removed or renamed field breaks every consumer, so the set of keys is pinned here.
    expect(Object.keys(payload.runs[0]).sort()).toEqual(
      [
        'after',
        'approvals',
        'attempts',
        'base',
        'baseline',
        'branch',
        'buildCommits',
        'buildStartedAt',
        'commit',
        'committedTree',
        'followUp',
        'group',
        'history',
        'id',
        'issue',
        'kind',
        'lastCheck',
        'learned',
        'lesson',
        'limit',
        'lastSession',
        'merge',
        'merging',
        'notes',
        'partOf',
        'phase',
        'pr',
        'repo',
        'setupCommits',
        'since',
        'slices',
        'slug',
        'specHash',
        'updatedAt',
        'updates',
        'verify',
        'worktree',
        'why',
        'workType',
      ].sort(),
    )
  })

  it('shows every repository outside a git working tree', async () => {
    const { env } = setup()
    const io = memoryIo(tempDir(), env)
    await runCli(['status'], io)
    expect(io.stdout[0]).toContain('Not inside a git repository')
  })

  it('says how to start when there is no work', async () => {
    const io = memoryIo(tempRepo(), { WHOLELOOP_HOME: tempDir() })
    await runCli(['status'], io)
    expect(io.stdout).toEqual(['No work in this repository yet. Start with /wl-plan <idea>.'])
  })

  it('refuses an unknown option with a usage error', async () => {
    const io = memoryIo(tempRepo(), { WHOLELOOP_HOME: tempDir() })
    expect(await runCli(['status', '--bogus'], io)).toBe(2)
    expect(io.stderr.join('')).toContain('Next: run it as wl status [--all] [--json]')
  })

  it('describes a missing repository without touching it', () => {
    const [run] = statusRuns(
      [
        {
          ...(projectRun(events(started)) as NonNullable<ReturnType<typeof projectRun>>),
          repo: '/gone',
        },
      ],
      () => false,
    )
    expect(run?.phase).toBe('missing')
    expect(describeRun(run as NonNullable<typeof run>)).toBe('repository not found')
  })
})

describe('store access boundary', () => {
  it('keeps every read and write of store files inside src/state', () => {
    const offenders: string[] = []
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) walk(path)
        else if (
          !path.startsWith(join('src', 'state')) &&
          /events\.jsonl|repos\.json/.test(readFileSync(path, 'utf8'))
        )
          offenders.push(path)
      }
    }
    walk('src')
    expect(offenders).toEqual([])
  })
})
