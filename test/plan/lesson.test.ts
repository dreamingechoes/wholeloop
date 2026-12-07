// A lesson becomes a guidance change through a normal run, which records the lesson it adopts (#117).
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { parseSpec } from '../../src/plan/spec.js'
import { nextLine } from '../../src/release/command.js'
import { releaseNotes } from '../../src/release/notes.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, newRunId } from '../../src/state/store.js'
import { SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const NEXT = 'pricing-guidance'
const FINDING = 'A build had to fix its own check, in 2 of 2 builds.'

/** A build that had to fix its own check, with the cause it recorded. */
function noted(store: string, repo: string, slug: string, note: string) {
  const id = newRunId(slug)
  appendEvent(store, id, repo, { type: 'plan.started', slug, idea: slug, workType: 'feat' })
  appendEvent(store, id, repo, {
    type: 'build.started',
    branch: `feat/${slug}`,
    base: 'b',
    limit: 3,
  })
  appendEvent(store, id, repo, { type: 'build.noted', note })
}

function project() {
  const store = tempDir()
  const repo = tempRepo()
  noted(store, repo, 'export-csv', 'Prices are stored in cents, so compare them as integers.')
  noted(store, repo, 'import-totals', 'Totals are in cents too.')
  const io = () => memoryIo(repo, { ...process.env, WHOLELOOP_HOME: store })
  return { store, repo, io }
}

describe('wl plan start --lesson', () => {
  it('records the lesson, as a docs change, in text, JSON and status', async () => {
    const { store, repo, io } = project()
    const out = io()
    expect(
      await run(
        ['plan', 'start', NEXT, '--lesson', 'own-check', 'Note cents in the guidance'],
        out,
      ),
    ).toBe(0)
    const text = out.stdout.join('\n')
    expect(text).toContain('Branch: docs/pricing-guidance')
    // Builds recorded in the same millisecond have no defined order.
    expect(text).toMatch(
      /^Adopts lesson: A build had to fix its own check, in 2 of 2 builds\. \((export-csv, import-totals|import-totals, export-csv)\)$/m,
    )
    const lesson = findRun(store, repo, NEXT)?.lesson
    expect(lesson).toMatchObject({ id: 'own-check', finding: FINDING })
    expect([...(lesson?.runs ?? [])].sort()).toEqual(['export-csv', 'import-totals'])
    const status = io()
    await run(['status'], status)
    expect(status.stdout.join('\n')).toContain('spec in progress (adopts lesson own-check)')

    const json = io()
    expect(
      await run(
        ['plan', 'start', 'cents-guidance', '--lesson', 'own-check', 'Again', '--json'],
        json,
      ),
    ).toBe(0)
    expect(JSON.parse(json.stdout.join('')).lesson).toMatchObject({ id: 'own-check' })
  })

  it('refuses a lesson that is not current, and starts nothing', async () => {
    const { store, repo, io } = project()
    const out = io()
    expect(await run(['plan', 'start', NEXT, '--lesson', 'sent-back', 'Guidance'], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      'sent-back is not a current lesson for this repository.\nNext: run wl lessons to see the current ones and their ids, or plan without --lesson.',
    )
    expect(findRun(store, repo, NEXT)).toBeNull()
    expect(existsSync(join(repo, '.wholeloop', 'work', NEXT))).toBe(false)
  })

  it('refuses a type other than docs', async () => {
    const { io } = project()
    expect(
      await run(['plan', 'start', NEXT, '--type', 'feat', '--lesson', 'own-check', 'G'], io()),
    ).toBe(2)
  })
})

describe('release of a lesson run', () => {
  it('points to wl lessons, while other runs keep /wl-learn', () => {
    const lesson = { id: 'own-check', finding: FINDING, runs: ['export-csv'] }
    expect(nextLine({ slug: 'cents-guidance', lesson, partOf: null })).toBe(
      'Next: wl lessons follows whether builds after this merge repeat the lesson.',
    )
    expect(nextLine({ slug: 'export-csv', lesson: null, partOf: null })).toBe(
      'Next: once the change has had time to show its effect, /wl-learn export-csv',
    )
  })
})

describe('release notes of a lesson run', () => {
  it('name the lesson and its builds', () => {
    const notes = releaseNotes({
      title: 'docs(guidance): note that prices are in cents',
      spec: parseSpec(SPEC),
      url: 'https://github.com/example/fixture/pull/9',
      merge: { commit: '1234567890abcdef', at: '2026-12-08T09:30:00Z' },
      followUps: [],
      run: {
        why: 'Two builds compared prices as decimals.',
        issue: null,
        lastCheck: null,
        lesson: { id: 'own-check', finding: FINDING, runs: ['export-csv', 'import-totals'] },
      } as never,
    })
    expect(notes.split('\n').slice(0, 5)).toEqual([
      '# docs(guidance): note that prices are in cents',
      '',
      `Adopts the lesson: ${FINDING} Seen in export-csv, import-totals.`,
      '',
      'Two builds compared prices as decimals.',
    ])
  })
})
