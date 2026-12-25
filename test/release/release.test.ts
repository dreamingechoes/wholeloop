// wl release records the merge of a build's pull request and writes notes from recorded state (#89).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { parseSpec } from '../../src/plan/spec.js'
import { releaseNotes } from '../../src/release/notes.js'
import { findRun } from '../../src/state/runs.js'
import { committedBuild, SLUG, SPEC } from '../helpers/flow.js'
import { repeatFixture } from '../helpers/temp.js'

const URL = 'https://github.com/example/fixture/pull/7'
const view = (state: string, merged = state === 'MERGED') =>
  JSON.stringify({
    state,
    title: 'fix(titles): collapse repeated spaces',
    url: URL,
    mergedAt: merged ? '2026-12-01T09:30:00Z' : null,
    mergeCommit: merged ? { oid: 'abcdef1234567890' } : null,
  })

const inReview = repeatFixture(
  async () => {
    const context = await committedBuild({ issue: 42 })
    expect(await run(['pr', SLUG], context.io())).toBe(0)
    return { ...context, state: () => findRun(context.store, context.repo, SLUG) }
  },
  ({ repo, remote, store, gh }) => [repo, remote, store, gh.bin],
)

describe('wl release', () => {
  it('records a merged pull request and writes its notes', async () => {
    const { store, io, state } = await inReview()
    const out = io({ FAKE_GH_VIEW: view('MERGED') })
    expect(await run(['release', SLUG], out)).toBe(0)
    expect(state()).toMatchObject({
      phase: 'released',
      merge: { commit: 'abcdef1234567890', at: '2026-12-01T09:30:00Z' },
    })
    const notes = readFileSync(join(store, 'runs', state()?.id ?? '', 'release.md'), 'utf8')
    expect(out.stdout.join('\n')).toContain(notes.trimEnd())
    expect(out.stdout.join('\n')).toContain(
      `Next: once the change has had time to show its effect, /wl-learn ${SLUG}`,
    )
    expect(notes).toContain(`Merged as abcdef1 on 2026-12-01: ${URL}. Closes #42.`)
    const status = io()
    await run(['status'], status)
    expect(status.stdout.join('\n')).toContain('merged as abcdef1 on 2026-12-01')
    // Running it again records nothing new.
    const events = () =>
      readFileSync(join(store, 'runs', state()?.id ?? '', 'events.jsonl'), 'utf8')
    const before = events()
    expect(await run(['release', SLUG], io({ FAKE_GH_VIEW: view('MERGED') }))).toBe(0)
    expect(events()).toBe(before)
  })

  it('refuses a pull request that is still open', async () => {
    const { io } = await inReview()
    const out = io({ FAKE_GH_VIEW: view('OPEN') })
    expect(await run(['release', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      `${URL} is still open.\nNext: ask the person to merge it, then run wl release ${SLUG}.`,
    )
  })

  it('records a pull request closed without merging once, and a later merge (#149)', async () => {
    const { io, store, state } = await inReview()
    const events = () =>
      readFileSync(join(store, 'runs', state()?.id ?? '', 'events.jsonl'), 'utf8')
    const out = io({ FAKE_GH_VIEW: view('CLOSED') })
    expect(await run(['release', SLUG], out)).toBe(1)
    expect(out.stdout.join('\n')).toBe(
      `${URL} was closed without being merged. Recorded, so wl next and wl status no longer wait for it.`,
    )
    expect(state()?.phase).toBe('closed')
    const before = events()
    expect(await run(['release', SLUG], io({ FAKE_GH_VIEW: view('CLOSED') }))).toBe(1)
    expect(events()).toBe(before)
    const status = io()
    await run(['status'], status)
    expect(status.stdout.join('\n')).toContain(`closed without merging: ${URL}`)
    const next = io()
    await run(['next'], next)
    // A machine without a client says so in another line.
    expect(next.stdout[0]).toBe('Nothing is in progress here.\n  /wl-plan <idea>')
    // Reopened and merged later, the merge still counts.
    expect(await run(['release', SLUG], io({ FAKE_GH_VIEW: view('MERGED') }))).toBe(0)
    expect(state()?.phase).toBe('released')
  })

  it('refuses a build without a pull request', async () => {
    const { io } = await committedBuild()
    const out = io()
    expect(await run(['release', SLUG], out)).toBe(3)
    expect(out.stderr.join('')).toBe(`${SLUG} has no pull request yet.\nNext: wl pr ${SLUG}`)
  })
})

describe('release notes', () => {
  it('show a why wrapped like a commit body as prose (#127)', () => {
    const notes = releaseNotes({
      title: 'fix(titles): collapse repeated spaces',
      spec: parseSpec(SPEC),
      url: URL,
      merge: { commit: 'abcdef1234567890', at: '2026-12-01T09:30:00Z' },
      followUps: [],
      run: {
        why: 'Repeated spaces made titles\nhard to scan.',
        issue: null,
        lastCheck: null,
      } as never,
    })
    expect(notes.split('\n')[2]).toBe('Repeated spaces made titles hard to scan.')
  })

  it('are built from recorded state only', () => {
    const spec = parseSpec(SPEC)
    const notes = releaseNotes({
      title: 'fix(titles): collapse repeated spaces',
      spec,
      url: URL,
      merge: { commit: 'abcdef1234567890', at: '2026-12-01T09:30:00Z' },
      followUps: [{ sha: '1234567aaaa', subject: 'test(titles): cover long runs' }],
      run: {
        why: 'Repeated spaces made titles hard to scan.',
        issue: null,
        approvals: 'spec',
        verify: 'standard',
        lastCheck: {
          attempt: 1,
          passed: true,
          tree: 't',
          checks: [],
          criteria: [
            {
              text: "'a  b' becomes 'a b'",
              status: 'passed',
              evidence: 'test "collapses spaces" passed in test',
            },
            { text: 'It reads well', status: 'person', evidence: 'for the person' },
          ],
        },
      } as never,
    })
    expect(notes).toBe(
      [
        '# fix(titles): collapse repeated spaces',
        '',
        'Repeated spaces made titles hard to scan.',
        '',
        `Merged as abcdef1 on 2026-12-01: ${URL}`,
        '',
        '## What changes',
        'Titles never contain repeated spaces.',
        '',
        '## Verified by wl',
        `- 'a  b' becomes 'a b' — test "collapses spaces" passed in test`,
        '',
        '## Not confirmed',
        '- It reads well — for the person',
        '',
        '## Follow-ups',
        '- 1234567 test(titles): cover long runs',
        '',
        'Approvals: spec. Verify: standard.',
        '',
      ].join('\n'),
    )
  })
})
