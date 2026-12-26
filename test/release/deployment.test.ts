// Production checks run against the merge's deployment, regardless of the pull request preview.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { run } from '../../src/cli/run.js'
import { appendEvent, readRun, writeRunFile } from '../../src/state/store.js'
import { fakeGh, SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const SLUG = 'publish-rows'
const COMMIT = 'abcdef1234567890'
const PR = { url: 'https://github.com/example/fixture/pull/7', number: 7 }
const check = { name: 'Production', status: 'completed', conclusion: 'success' }
const pending = { context: 'Production', state: 'pending' }
const merge = {
  type: 'pr.merged',
  ...PR,
  commit: COMMIT,
  mergedAt: '2026-12-01T10:00:00Z',
} as const

function fixture(released: boolean) {
  const repo = tempRepo()
  const store = tempDir()
  const gh = fakeGh()
  const file = join(tempDir(), 'deployment.json')
  const finished = join(repo, 'success-ran')
  appendEvent(store, SLUG, repo, { type: 'plan.started', slug: SLUG })
  appendEvent(store, SLUG, repo, { type: 'pr.opened', ...PR })
  if (released) appendEvent(store, SLUG, repo, merge)
  writeRunFile(
    store,
    SLUG,
    'spec.md',
    `${SPEC}\n## Success\n- [ ] The rows are visible — checked by command "touch success-ran"\n`,
  )
  return {
    io: () =>
      memoryIo(repo, {
        PATH: `${gh.bin}${delimiter}${process.env.PATH}`,
        WHOLELOOP_HOME: store,
        FAKE_GH_DEPLOYMENT: file,
        FAKE_GH_VIEW: JSON.stringify({
          ...PR,
          state: 'MERGED',
          title: 'Publish rows',
          mergedAt: merge.mergedAt,
          mergeCommit: { oid: COMMIT },
        }),
      }),
    write: (response: object) => writeFileSync(file, JSON.stringify(response)),
    log: () => readFileSync(gh.log, 'utf8'),
    events: () => readRun(store, SLUG),
    checked: () => existsSync(finished),
  }
}

describe('checking a merge deployment', () => {
  it.each([
    ['pending', { statuses: [pending] }, 'Deployment of abcdef1 still running (Production)'],
    ['completed', { check_runs: [check] }, 'Deployment of abcdef1 completed.'],
    ['absent', {}, 'No deployment statuses or check runs for abcdef1.'],
  ] as const)('reports a %s deployment in release', async (state, data, line) => {
    const f = fixture(false)
    f.write(data)
    const human = f.io()
    expect(await run(['release', SLUG], human)).toBe(0)
    expect(human.stdout.join('\n').split('\n')).toContain(line)
    if (state === 'pending')
      expect(human.stdout.join('\n')).toContain(
        `Next: run wl learn ${SLUG} in this turn. It waits for the deployment.`,
      )
    const json = f.io()
    expect(await run(['release', SLUG, '--json'], json)).toBe(0)
    expect(JSON.parse(json.stdout.join('')).deployment).toEqual({
      commit: COMMIT,
      state,
      contexts: state === 'pending' ? ['Production'] : [],
    })
    expect(f.log()).toContain(`commits/${COMMIT}/status`)
    expect(f.log()).toContain(`commits/${COMMIT}/check-runs`)
  })

  it.each(['on', 'off'])('follows a pending deployment with chain %s', async (chain) => {
    const f = fixture(false)
    expect(await run(['config', 'set', 'chain', chain], f.io())).toBe(0)
    f.write({ statuses: [pending] })
    const release = f.io()
    expect(await run(['release', SLUG], release)).toBe(0)
    const next = f.io()
    expect(await run(['next'], next)).toBe(0)
    expect(next.stdout.join('\n')).toContain(`wl-learn ${SLUG}`)
    expect(next.stdout.join('\n').includes('Follow it now.')).toBe(chain === 'on')
    expect(release.stdout.join('\n').includes('in this turn')).toBe(chain === 'on')
  })

  it.each(['completed', 'failed', 'timeout'])(
    'waits before checking learn when deployment is %s',
    async (outcome) => {
      const f = fixture(true)
      f.write({ statuses: [pending] })
      const io = f.io()
      const before = f.events()
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
      try {
        const learning = run(['learn', SLUG], io)
        expect(io.stdout.join('\n')).toContain('Waiting up to 10 minutes.')
        expect(f.checked()).toBe(false)
        if (outcome === 'timeout') vi.setSystemTime(Date.now() + 585_000)
        else
          f.write({
            check_runs: [{ ...check, conclusion: outcome === 'failed' ? 'failure' : 'success' }],
          })
        await vi.advanceTimersByTimeAsync(15_000)
        vi.useRealTimers()
        expect(await learning).toBe(outcome === 'timeout' ? 3 : 0)
        if (outcome === 'timeout') {
          expect(f.events()).toEqual(before)
          expect(f.checked()).toBe(false)
          expect(io.stderr.join('\n')).toContain('Success checks did not run.')
        } else {
          expect(f.checked()).toBe(true)
          expect(io.stdout.join('\n')).toContain('Finished waiting for deployment of abcdef1.')
          if (outcome === 'failed')
            expect(io.stdout.join('\n')).toContain(
              'Deployment of abcdef1 failed (Production).\nSuccess:',
            )
        }
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it('runs Success checks immediately with --no-wait', async () => {
    const f = fixture(true)
    f.write({ statuses: [pending] })
    expect(await run(['learn', SLUG, '--no-wait'], f.io())).toBe(0)
    expect(f.checked()).toBe(true)
  })
})

describe('a deployment recorded just after the merge (#285)', () => {
  it('is read once more before learn takes none as the answer', async () => {
    const repo = tempRepo()
    const store = tempDir()
    const gh = fakeGh()
    const file = join(tempDir(), 'deployment.json')
    writeFileSync(file, '{}')
    appendEvent(store, SLUG, repo, { type: 'plan.started', slug: SLUG })
    appendEvent(store, SLUG, repo, { type: 'pr.opened', ...PR })
    appendEvent(store, SLUG, repo, { ...merge, mergedAt: new Date().toISOString() })
    writeRunFile(store, SLUG, 'spec.md', SPEC)
    const recorded = setTimeout(
      () => writeFileSync(file, JSON.stringify({ check_runs: [check] })),
      100,
    )
    const out = memoryIo(repo, {
      PATH: `${gh.bin}${delimiter}${process.env.PATH}`,
      WHOLELOOP_HOME: store,
      FAKE_GH_DEPLOYMENT: file,
      WHOLELOOP_LAST_READ_MS: '800',
    })
    expect(await run(['learn', SLUG], out), out.stderr.join('\n')).toBe(0)
    clearTimeout(recorded)
    const reads = readFileSync(gh.log, 'utf8')
      .split('\n')
      .filter((line) => line.includes('/check-runs')).length
    expect(reads).toBeGreaterThan(1)
  })

  it('is not waited for long after the merge', async () => {
    const f = fixture(true)
    f.write({})
    const out = f.io()
    const started = Date.now()
    expect(await run(['learn', SLUG], out)).toBe(0)
    expect(Date.now() - started).toBeLessThan(15_000)
    expect(
      f
        .log()
        .split('\n')
        .filter((line) => line.includes('/check-runs')),
    ).toHaveLength(1)
  })
})
