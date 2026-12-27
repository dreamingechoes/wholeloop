// Work can end after any step, keeps its result, and goes on later as if it had not ended (#590).
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import type { NewEvent } from '../../src/state/events.js'
import { findRun, listRuns } from '../../src/state/runs.js'
import { appendEvent, readRun, writeRunFile } from '../../src/state/store.js'
import { nextAction } from '../../src/status/next.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const SLUG = 'export-orders'
const plan: NewEvent = { type: 'plan.started', slug: SLUG }
const approved: NewEvent = { type: 'plan.approved', hash: 'abc' }
const build: NewEvent = { type: 'build.started', branch: 'feat/x', base: 'main', limit: 3 }
const commit: NewEvent = { type: 'build.committed', commit: 'abc' }
const pr: NewEvent = { type: 'pr.opened', url: 'https://example.invalid/pull/7', number: 7 }
const merged: NewEvent = {
  ...{ type: 'pr.merged', url: 'https://example.invalid/pull/7', number: 7, commit: 'abc' },
  mergedAt: '2026-12-01T10:00:00Z',
}
const frame: NewEvent = { type: 'frame.started', slug: SLUG, problem: 'Exports fail' }
const decided = (decision: 'go' | 'hold' | 'drop'): NewEvent => ({
  ...{ type: 'frame.decided', decision, note: 'It costs renewals' },
})
const question: NewEvent = {
  ...{ type: 'discover.started', slug: SLUG, question: 'Why?', budget: 30_000 },
}
const briefed: NewEvent = { type: 'discover.finished', spent: null, budget: 30_000 }

function project(events: NewEvent[] = []) {
  const repo = tempRepo()
  const store = tempDir()
  for (const event of events) appendEvent(store, SLUG, repo, event)
  const wl = async (...args: string[]) => {
    const io = memoryIo(repo, { ...isolatedClientEnv(), WHOLELOOP_HOME: store })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const next = () => nextAction(listRuns(store, { repo }), () => false).action
  return { repo, store, wl, next, state: () => findRun(store, repo, SLUG) }
}

describe('wl done', () => {
  it.each([
    ['a problem', [frame, decided('go')], 'its decision to go ahead', '--from export-orders'],
    ['a spec', [plan, approved], 'its approved spec', 'wl build start export-orders'],
  ])('ends %s with its result, once, and wl next goes on', async (_, events, result, again) => {
    const f = project(events)
    expect(f.next()).toMatchObject({ slug: SLUG })
    const done = await f.wl('done', SLUG, '--note', 'the platform team builds it')
    expect(done.code, done.err).toBe(0)
    expect(done.out).toContain(`Done: ${SLUG} ends with ${result}.\nNext: nothing. `)
    expect(done.out).toContain(again)
    expect(f.next().kind).toBe('idea')
    expect((await f.wl('status')).out).toMatch(/done\s+ended with its .*: the platform team builds/)
    expect((await f.wl('done', SLUG)).out).toContain('Already done')
    const kinds = readRun(f.store, SLUG).map(({ type }) => type)
    expect(kinds.filter((type) => type === 'run.done')).toHaveLength(1)
    expect((await f.wl('log', SLUG)).out).toContain('Done: the platform team builds it')
  })

  it.each([
    ['a question in progress', [question], `wl discover finish ${SLUG}`],
    ['a finished brief', [question, briefed], `wl open ${SLUG} --print`],
    ['a problem without a decision', [frame], `wl frame decide ${SLUG} go|hold|drop`],
    ['a problem on hold', [frame, decided('hold')], `wl frame decide ${SLUG} go|drop`],
    ['a dropped problem', [frame, decided('drop')], 'wl next'],
    ['a plan in progress', [plan], `wl plan approve ${SLUG}`],
    ['a build', [plan, approved, build], `wl build start ${SLUG}`],
    ['a commit', [plan, approved, build, commit], `wl pr ${SLUG}`],
    ['a pull request', [plan, approved, build, commit, pr], `wl pr ${SLUG}`],
    ['a merge', [plan, approved, build, commit, pr, merged], `wl learn ${SLUG}`],
  ])('refuses %s and names what is due', async (_, events, next) => {
    const f = project(events)
    const refused = await f.wl('done', SLUG)
    expect(refused.code).toBe(3)
    expect(refused.err).toContain(next)
    expect(readRun(f.store, SLUG)).toHaveLength(events.length)
  })

  it.each([
    ['a new approval', [plan, approved], approved, 'approved'],
    ['a build', [plan, approved], build, 'building'],
    ['a new decision', [frame, decided('go')], decided('go'), 'go'],
  ])('opens the work again with %s', async (_, events, event, phase) => {
    const f = project(events)
    await f.wl('done', SLUG)
    expect(f.state()?.ended).toBeDefined()
    appendEvent(f.store, SLUG, f.repo, event)
    expect(f.state()?.ended).toBeUndefined()
    expect(f.state()?.phase).toBe(phase)
    expect(f.next().slug).toBe(SLUG)
  })

  it('opens a problem again when a plan starts from it', async () => {
    const f = project([frame, decided('go')])
    await f.wl('done', SLUG)
    const planned = await f.wl('plan', 'start', 'fix-exports', '--from', SLUG, 'Fix the exports')
    expect(planned.code, planned.err).toBe(0)
    const { out } = await f.wl('status')
    expect(out).toMatch(/export-orders\s+go .*planned as fix-exports/)
    expect((await f.wl('done', SLUG)).err).toContain('already planned as fix-exports')
  })

  it.each([
    [[], 'Name one piece of work'],
    [[SLUG, 'other'], 'Name one piece of work'],
    [[SLUG, '--note', ' '], 'Say why'],
  ])('refuses %j as a usage error', async (args, message) => {
    const refused = await project([plan, approved]).wl('done', ...args)
    expect(refused.code).toBe(2)
    expect(refused.err).toContain(message)
  })
})

describe('the document outside the store', () => {
  const text = '---\nslug: export-orders\n---\n# Exports fail\n\n## Problem\nThey time out.\n'
  const body = '# Exports fail\n\n## Problem\nThey time out.'

  it.each([
    ['a brief', [question, briefed], 'brief.md'],
    ['a problem', [frame, decided('go')], 'problem.md'],
    ['a spec', [plan, approved], 'spec.md'],
  ])('prints only the document of %s, and writes it to a new file', async (_, events, name) => {
    const f = project(events)
    writeRunFile(f.store, SLUG, name, text)
    expect(await f.wl('open', SLUG, '--print')).toEqual({ code: 0, out: body, err: '' })
    const to = 'docs/notes/exports.md'
    expect((await f.wl('open', SLUG, '--to', to)).out).toContain(`Wrote ${to}.`)
    expect(readFileSync(join(f.repo, to), 'utf8')).toBe(`${body}\n`)
    writeFileSync(join(f.repo, to), 'Mine.\n')
    const again = await f.wl('open', SLUG, '--to', to)
    expect(again.code).toBe(3)
    expect(again.err).toContain('already exists')
    expect(readFileSync(join(f.repo, to), 'utf8')).toBe('Mine.\n')
  })

  it('refuses a path that leaves the repository, and one of Git', async () => {
    const f = project([question, briefed])
    writeRunFile(f.store, SLUG, 'brief.md', text)
    const out = tempDir()
    mkdirSync(join(f.repo, 'docs'))
    symlinkSync(out, join(f.repo, 'docs', 'linked'))
    for (const to of ['../exports.md', join(out, 'exports.md'), 'docs/linked/exports.md', '.']) {
      const refused = await f.wl('open', SLUG, '--to', to)
      expect(refused.code, to).toBe(3)
      expect(refused.err, to).toContain('is outside the repository')
    }
    expect(existsSync(join(out, 'exports.md'))).toBe(false)
    expect((await f.wl('open', SLUG, '--to', '.git/exports.md')).err).toContain('belongs to Git')
  })

  it('says what is missing before there is a document', async () => {
    const refused = await project([question]).wl('open', SLUG, '--print')
    expect(refused.code).toBe(3)
    expect(refused.err).toContain('has no brief.md yet')
  })

  it.each([
    [['--print', '--json'], '--print writes the document'],
    [['--print', '--to', 'a.md'], '--print writes the document'],
    [['--to', ''], 'Name one new file'],
  ])('refuses %j as a usage error', async (flags, message) => {
    const refused = await project([plan, approved]).wl('open', SLUG, ...flags)
    expect(refused.code).toBe(2)
    // With --json the refusal is an object on the standard output.
    expect(refused.out + refused.err).toContain(message)
  })
})
