// A plan that iterates on or removes a released change records which one it continues (#97).
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { parseSpec } from '../../src/plan/spec.js'
import { releaseNotes } from '../../src/release/notes.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent } from '../../src/state/store.js'
import { committedBuild, SLUG, SPEC } from '../helpers/flow.js'
import { repeatFixture } from '../helpers/temp.js'

const MERGED = JSON.stringify({
  state: 'MERGED',
  title: 'fix(titles): collapse repeated spaces',
  url: 'https://github.com/example/fixture/pull/7',
  mergedAt: '2026-12-01T09:30:00Z',
  mergeCommit: { oid: 'abcdef1234567890' },
})
const NEXT = 'keep-single-spaces-in-headings'

const freshRelease = repeatFixture(
  async () => {
    const context = await committedBuild()
    expect(await run(['pr', SLUG], context.io())).toBe(0)
    expect(await run(['release', SLUG], context.io({ FAKE_GH_VIEW: MERGED }))).toBe(0)
    return context
  },
  ({ repo, remote, store, gh }) => [repo, remote, store, gh.bin],
)

/** A released build, with the person's decision recorded when one is given. */
async function released(decision?: string, note?: string) {
  const context = await freshRelease()
  if (decision) {
    const args = ['learn', SLUG, '--decision', decision, ...(note ? ['--note', note] : [])]
    expect(await run(args, context.io())).toBe(0)
  }
  return context
}

describe('wl plan start --after', () => {
  it.each([
    ['iterate', 'Headings still collapse.', 'Iterates on'],
    ['remove', undefined, 'Removes'],
  ])('records a link to a change sent back with %s', async (decision, note, verb) => {
    const { io, store, repo } = await released(decision, note)
    const out = io()
    expect(
      await run(['plan', 'start', NEXT, '--type', 'fix', '--after', SLUG, 'Fix headings'], out),
    ).toBe(0)
    expect(out.stdout.join('\n')).toContain(
      `${verb}: ${SLUG}, sent back with ${decision}${note ? `: ${note}` : ''}`,
    )
    const earlier = findRun(store, repo, SLUG)
    expect(findRun(store, repo, NEXT)?.after).toEqual({ run: earlier?.id, slug: SLUG, decision })
    const status = io()
    await run(['status'], status)
    expect(status.stdout.join('\n')).toContain(`spec in progress (${verb.toLowerCase()} ${SLUG})`)
  })

  it('gives the decision and its note in JSON', async () => {
    const { io } = await released('iterate', 'Headings still collapse.')
    const out = io()
    expect(await run(['plan', 'start', NEXT, '--after', SLUG, 'Fix headings', '--json'], out)).toBe(
      0,
    )
    expect(JSON.parse(out.stdout.join(''))).toMatchObject({
      after: { slug: SLUG, decision: 'iterate', note: 'Headings still collapse.' },
    })
  })

  it.each([
    [
      'an unknown run',
      undefined,
      'no-such-change',
      `No run named no-such-change here to continue.`,
    ],
    [
      'a run without a decision',
      undefined,
      SLUG,
      `${SLUG} has no decision recorded after release.\nNext: run /wl-learn ${SLUG} first, or plan without --after.`,
    ],
    [
      'a run that was kept',
      'keep',
      SLUG,
      `${SLUG} was kept, so there is nothing to iterate on or remove.\nNext: plan the idea as new work, without --after.`,
    ],
  ])('refuses %s, and starts nothing', async (_name, decision, after, message) => {
    const { io, store, repo } = await released(decision)
    const out = io()
    expect(await run(['plan', 'start', NEXT, '--after', after, 'Fix headings'], out)).toBe(3)
    expect(out.stderr.join('')).toContain(message)
    expect(findRun(store, repo, NEXT)).toBeNull()
  })
})

describe('release notes of a linked change', () => {
  it('are written by wl release with the earlier title and merge', async () => {
    const { io, store, repo } = await released('iterate', 'Headings still collapse.')
    expect(await run(['plan', 'start', NEXT, '--after', SLUG, 'Fix headings'], io())).toBe(0)
    const next = findRun(store, repo, NEXT)
    // The second build's own steps are covered elsewhere; only its pull request matters here.
    appendEvent(store, next?.id ?? '', repo, { type: 'pr.opened', url: 'u', number: 8 })
    const view = JSON.parse(MERGED)
    const out = io({
      FAKE_GH_VIEW: JSON.stringify({ ...view, title: 'fix(headings): keep single spaces' }),
    })
    expect(await run(['release', NEXT], out)).toBe(0)
    expect(out.stdout.join('\n')).toContain(
      '# fix(headings): keep single spaces\n\nIterates on fix(titles): collapse repeated spaces, merged as abcdef1.',
    )
  })

  it.each([
    ['iterate', 'Iterates on fix(titles): collapse repeated spaces, merged as abcdef1.'],
    ['remove', 'Removes fix(titles): collapse repeated spaces, merged as abcdef1.'],
  ] as const)('name the change it continues after %s', (decision, line) => {
    const notes = releaseNotes({
      title: 'fix(headings): keep single spaces',
      spec: parseSpec(SPEC),
      url: 'https://github.com/example/fixture/pull/8',
      merge: { commit: '1234567890abcdef', at: '2026-12-02T09:30:00Z' },
      followUps: [],
      earlier: {
        title: 'fix(titles): collapse repeated spaces',
        commit: 'abcdef1234567890',
        decision,
      },
      run: { why: 'Headings collapsed too.', issue: null, lastCheck: null } as never,
    })
    expect(notes.split('\n').slice(0, 5)).toEqual([
      '# fix(headings): keep single spaces',
      '',
      line,
      '',
      'Headings collapsed too.',
    ])
  })
})
