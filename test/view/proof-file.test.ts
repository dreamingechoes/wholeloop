// wl view <slug> --to writes one file where it is told, and never over something of somebody else (#685).
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { keepOutput } from '../../src/build/check-output.js'
import { HEADLESS } from '../../src/shared/headless.js'
import {
  appendEvent,
  readRun,
  writeRepositoryState,
  writeUserConfig,
} from '../../src/state/store.js'
import { parseProof } from '../../src/view/proof/file.js'
import { keepProofs } from '../../src/view/proof/keep.js'
import { tempDir } from '../helpers/temp.js'
import {
  type Change,
  changed,
  finished,
  RUN,
  recordChange,
  SLUG,
  terminal,
} from './proof-fixture.js'

let change: Change
let wl: ReturnType<typeof terminal>
let folder: string
beforeEach(() => {
  change = changed()
  recordChange(change, finished(change))
  wl = terminal(change)
  folder = tempDir()
})
const printed = 'ok 1 - joins\nTOTAL 3 passed'
const keep = () =>
  keepOutput(change.store, RUN, {
    ...{ attempt: 1, tree: change.tree, env: { API_TOKEN: 'q1w2e3r4t5' } },
    checks: [
      {
        name: 'test',
        command: 'x',
        durationMs: 1,
        exitCode: 0,
        timedOut: false,
        summary: [],
        location: '',
        output: `\u001b[32m${printed}\u001b[0m with q1w2e3r4t5\n`,
      },
    ],
  })

describe('the file', () => {
  it('is written, says what it proves, and is written again when the change goes on', async () => {
    const file = join(folder, 'proof.html')
    const { code, out } = await wl(['view', SLUG, '--to', file])
    expect(code, out).toBe(0)
    expect(out.split('\n')[0]).toBe(
      `Proof of ${SLUG}, commit ${change.commit.slice(0, 7)}: 7 criteria, 1 of them proven, 1 review, approved by a person.`,
    )
    expect(out.split('\n').at(-1)).toBe(`Written: ${file}`)
    const first = parseProof(readFileSync(file, 'utf8'))
    expect(first).toMatchObject({ whole: true, same: true, proof: { slug: SLUG } })
    expect(first?.proof.files.map(({ path, status }) => [path, status])).toEqual([
      ['products.js', 'modified'],
      ['products.test.js', 'added'],
    ])
    appendEvent(change.store, RUN, change.repo, { type: 'run.done' })
    expect((await wl(['view', SLUG, '--to', file])).code).toBe(0)
    expect(parseProof(readFileSync(file, 'utf8'))?.proof.recorded).not.toBe(first?.proof.recorded)
    expect(readdirSync(folder)).toEqual(['proof.html'])
  })

  it('prints only its data with --json, and writes nothing by itself', async () => {
    const { code, out } = await wl(['view', SLUG, '--json'])
    expect(code).toBe(0)
    expect(JSON.parse(out)).toMatchObject({ schema: 'wholeloop/proof@1', slug: SLUG })
    const file = join(folder, 'proof.html')
    const both = await wl(['view', SLUG, '--to', file, '--json'])
    expect(JSON.parse(both.out).slug).toBe(SLUG)
    expect(existsSync(file)).toBe(true)
  })

  it.each([
    [
      'a file of somebody else',
      (file: string) => writeFileSync(file, 'My notes'),
      'did not write it',
    ],
    ['a folder', (file: string) => mkdirSync(file), 'did not write it'],
    [
      'a link',
      (file: string) => {
        writeFileSync(`${file}.notes`, 'My notes')
        symlinkSync(`${file}.notes`, file)
      },
      'did not write it',
    ],
  ])('is not written over %s', async (_, prepare, why) => {
    const file = join(folder, 'proof.html')
    prepare(file)
    const before = readdirSync(folder)
    const { code, err } = await wl(['view', SLUG, '--to', file])
    expect([code, err]).toEqual([3, expect.stringContaining(why)])
    expect(readdirSync(folder)).toEqual(before)
  })

  it('is not written over its own page once somebody changed it, or over another change', async () => {
    const file = join(folder, 'proof.html')
    await wl(['view', SLUG, '--to', file])
    const page = readFileSync(file, 'utf8')
    writeFileSync(file, page.replace('</main>', '<p>My words</p></main>'))
    expect((await wl(['view', SLUG, '--to', file])).err).toContain('was changed after wl wrote it')
    writeFileSync(file, page)
    const other = { ...change, store: tempDir() }
    const events = finished(change).map((event) =>
      event.type === 'plan.started' ? { ...event, slug: 'other' } : event,
    )
    recordChange(other, events, null, 'other-d4e5f6')
    const { code, err } = await terminal(other)(['view', 'other', '--to', file])
    expect([code, err]).toEqual([3, expect.stringContaining(`has the proof of ${SLUG}`)])
    expect(readFileSync(file, 'utf8')).toBe(page)
  })

  it.each([
    [['view', 'nothing', '--to', 'a.html'], 3, 'No work is named nothing'],
    [['view', 'unique-product', '--to', 'a.html'], 3, SLUG],
    [['view', SLUG, '--to', 'missing/a.html'], 3, 'There is no folder'],
    [['view', '--to', 'a.html'], 2, 'Name one change'],
    [['view', SLUG, '--with', 'output'], 2, '--to'],
    [['view', SLUG, '--with', 'names', '--to', 'a.html'], 2, '--with takes output'],
    [['view', SLUG, '--no-open', '--to', 'a.html'], 2, 'Name one change'],
  ])('refuses %j', async (args, code, why) => {
    const result = await wl(args)
    expect([result.code, result.err]).toEqual([code, expect.stringContaining(why)])
  })

  it('is not for a turn, or for work without a commit', async () => {
    const file = join(folder, 'proof.html')
    expect((await wl(['view', SLUG, '--to', file], { [HEADLESS]: RUN })).code).toBe(3)
    const early = { ...change, store: tempDir() }
    recordChange(early, finished(change).slice(0, 5))
    const { code, err } = await terminal(early)(['view', SLUG, '--to', file])
    expect([code, err]).toEqual([3, expect.stringContaining('nothing committed')])
    const question = { ...change, store: tempDir() }
    recordChange(question, [
      { type: 'discover.started', slug: SLUG, question: 'Who counts?', budget: 1000 },
    ])
    expect((await terminal(question)(['view', SLUG, '--to', file])).err).toContain('is a question')
    expect(existsSync(file)).toBe(false)
  })
})

describe('what the checks printed', () => {
  it('is counted and stays out until it is asked for', async () => {
    keep()
    const file = join(folder, 'proof.html')
    const { out } = await wl(['view', SLUG, '--to', file])
    expect(out).toContain('Left out: what 1 check printed.')
    expect(readFileSync(file, 'utf8')).not.toContain('TOTAL')
  })

  it('is shown before it is written, and only with a yes', async () => {
    keep()
    const file = join(folder, 'proof.html')
    const args = ['view', SLUG, '--to', file, '--with', 'output']
    const shown = await wl(args)
    expect(shown.code).toBe(3)
    expect(shown.out).toContain(
      `The file would also have this:\n--- test\n${printed} with <hidden>`,
    )
    expect(shown.err).toContain('--yes')
    expect(existsSync(file)).toBe(false)
    expect((await wl([...args, '--yes'])).code).toBe(0)
    const page = readFileSync(file, 'utf8')
    expect(page).toContain('TOTAL 3 passed with &lt;hidden&gt;')
    expect(page).not.toMatch(/q1w2e3r4t5|\[32m/)
  })

  it('says that it was not kept for a change of before', async () => {
    const { out } = await wl(['view', SLUG, '--json', '--with', 'output'])
    expect(JSON.parse(out).unknown).toContain('What its checks printed was not kept.')
  })
})

describe('proof-folder', () => {
  const place = () => ({
    root: change.repo,
    store: change.store,
    env: { HOME: folder },
    now: Date.now(),
  })
  const allow = (grantedAt = '2026-12-01T00:00:00.000Z') =>
    writeRepositoryState(change.store, 'policy', change.repo, {
      ...{ id: 'policy-one', root: change.repo, grantedAt, changedAt: grantedAt },
      ...{ expiresAt: grantedAt, revoked: false, until: 'draft', integration: null, points: [] },
      ...{ kinds: ['fix'], paths: ['.'], forbid: [], attempts: 3, maxDiff: 400, runs: 1 },
      ...{ comment: false, tokens: { run: 1, day: 1 }, seconds: { run: 1, day: 1 } },
    })
  const ended = { type: 'headless.stopped', stop: { reason: 'endpoint', message: '', next: '' } }
  const record = (by: 'person' | 'policy', more: readonly unknown[] = [ended]) => {
    change = { ...change, store: tempDir() }
    recordChange(change, [...finished(change, by), ...more] as Parameters<typeof recordChange>[1])
    allow()
    writeUserConfig(change.store, { 'proof-folder': folder })
  }

  it.each([
    ['none', ['config', 'set', 'proof-folder', 'none'], 0],
    ['an absolute folder', ['config', 'set', 'proof-folder', '/tmp/proofs', '--user'], 0],
    ['a folder of the person', ['config', 'set', 'proof-folder', '~/proofs'], 0],
    ['a relative one', ['config', 'set', 'proof-folder', 'proofs'], 3],
  ])('takes %s', async (_, args, code) => {
    expect((await wl(args)).code).toBe(code)
  })

  it('has one file for each change that a policy finished, and the last of its story', () => {
    record('policy')
    const notes: string[] = []
    keepProofs(place(), notes)
    keepProofs(place(), notes)
    expect([notes, readdirSync(folder)]).toEqual([[], [`${RUN}.html`]])
    const file = join(folder, `${RUN}.html`)
    const before = readFileSync(file, 'utf8')
    appendEvent(change.store, RUN, change.repo, {
      ...{ type: 'pr.merged', url: 'https://code.example.test/orders/pull/7', number: 7 },
      ...{ commit: 'f'.repeat(40), mergedAt: '2026-12-02T10:00:00.000Z' },
    })
    keepProofs(place(), notes)
    expect(readFileSync(file, 'utf8')).not.toBe(before)
    expect(parseProof(readFileSync(file, 'utf8'))?.proof.after?.said).toEqual([
      'Merged on 2026-12-02 as fffffff.',
    ])
    expect(readdirSync(folder)).toHaveLength(1)
  })

  it.each([
    ['a person decided everything', () => record('person')],
    ['the policy has not finished', () => record('policy', [])],
    [
      'an earlier policy finished it',
      () => {
        record('policy')
        allow('2027-01-01T00:00:00.000Z')
      },
    ],
    [
      'nobody chose a folder',
      () => {
        record('policy')
        writeUserConfig(change.store, {})
      },
    ],
  ])('writes nothing when %s', (_, prepare) => {
    prepare()
    const notes: string[] = []
    keepProofs(place(), notes)
    expect([notes, readdirSync(folder)]).toEqual([[], []])
  })

  it('says why a proof was not written, and stops nothing', () => {
    record('policy')
    const file = join(folder, `${RUN}.html`)
    writeFileSync(file, 'My notes')
    const notes: string[] = []
    keepProofs(place(), notes)
    expect(notes).toEqual([expect.stringContaining('its proof was not written')])
    expect(readFileSync(file, 'utf8')).toBe('My notes')
    writeUserConfig(change.store, { 'proof-folder': join(change.repo, 'proofs') })
    keepProofs(place(), notes)
    expect(notes[1]).toContain('inside the project')
    expect(existsSync(join(change.repo, 'proofs'))).toBe(false)
  })
})
