// An adopted lesson is followed by the builds after its merge, and reported again only if they
// repeat it (#118).
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { adoptedLines, followLessons } from '../../src/learn/adopted.js'
import type { RunState } from '../../src/state/run-state.js'
import { appendEvent, newRunId } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const FINDING = 'A build had to fix its own check, in 2 of 3 builds.'
const MERGED = '2026-12-08T10:00:00Z'

const build = (slug: string, extra: Partial<RunState> = {}): RunState =>
  ({
    id: `${slug}-id`,
    repo: '/work/shop',
    slug,
    branch: `feat/${slug}`,
    phase: 'committed',
    history: [{ followUp: 0, attempt: 1, passed: true, failing: [] }],
    baseline: { passed: true, checks: [] },
    lastCheck: null,
    followUp: 0,
    notes: [],
    lesson: null,
    merge: null,
    learned: null,
    buildStartedAt: '2026-12-07T10:00:00Z',
    ...extra,
  }) as RunState

const before = [
  build('export-csv', { notes: ['Prices are stored in cents.'] }),
  build('import-totals', { notes: ['Totals are in cents too.'] }),
]
const adoption = build('pricing-guidance', {
  lesson: { id: 'own-check', finding: FINDING, runs: ['export-csv', 'import-totals'] },
  merge: { commit: '1a2b3c4d5e6f', at: MERGED },
})
const builtLater = (slug: string, notes: string[] = []) =>
  build(slug, { notes, buildStartedAt: '2026-12-09T10:00:00Z' })

describe('followLessons', () => {
  it.each<[string, RunState[], string[]]>([
    [
      'too early, with one build since',
      [builtLater('trim-names')],
      [
        'Since then: 1 build, repeated in none.',
        'Too early to tell: it needs 3 builds since the merge.',
      ],
    ],
    [
      'holding, with one repeat in three builds',
      [
        builtLater('trim-names'),
        builtLater('trim-emails', ['Emails are lowercased.']),
        builtLater('trim-phones'),
      ],
      [
        'Since then: 3 builds, repeated in 1 (trim-emails).',
        'It is holding: no more than one build since repeated it.',
      ],
    ],
    [
      'not helping, with two repeats',
      [
        builtLater('trim-names', ['Names are trimmed.']),
        builtLater('trim-emails', ['Emails too.']),
      ],
      [
        'Since then: 2 builds, repeated in 2 (trim-names, trim-emails).',
        'It has not helped yet: revise the guidance, or remove it with /wl-learn pricing-guidance --decision remove and a new plan after it.',
      ],
    ],
  ])('says %s, on exact text', (_name, later, lines) => {
    const { adopted } = followLessons([...before, adoption, ...later])
    expect(adoptedLines(adopted)).toEqual([
      'Adopted:',
      `- ${FINDING} Adopted in pricing-guidance, merged 1a2b3c4 on 2026-12-08.`,
      ...lines.map((line) => `  ${line}`),
    ])
  })

  it('leaves out builds before the merge and in another repository', () => {
    const elsewhere = build('other-repo', {
      repo: '/work/blog',
      notes: ['x'],
      buildStartedAt: '2026-12-09T10:00:00Z',
    })
    const { adopted } = followLessons([...before, adoption, elsewhere])
    expect(adopted[0]).toMatchObject({ since: 0, repeated: [] })
  })

  it('reports the lesson again only when it recurs after the merge, from those builds', () => {
    expect(followLessons([...before, adoption]).current).toEqual([])
    const again = followLessons([
      ...before,
      adoption,
      builtLater('trim-names', ['Names are trimmed.']),
      builtLater('trim-emails', ['Emails too.']),
    ]).current
    expect(again.map((lesson) => [lesson.id, lesson.runs])).toEqual([
      ['own-check', ['trim-names', 'trim-emails']],
    ])
  })

  it('keeps the lesson current until its run is merged', () => {
    const open = { ...adoption, merge: null } as RunState
    expect(followLessons([...before, open]).current.map((lesson) => lesson.id)).toEqual([
      'own-check',
    ])
  })
})

describe('wl lessons and wl plan start with an adopted lesson', () => {
  it('lists it in text and JSON, and no start prints it as current', async () => {
    const store = tempDir()
    const repo = tempRepo()
    for (const [slug, note] of [
      ['export-csv', 'Prices are stored in cents.'],
      ['import-totals', 'Totals are in cents too.'],
    ] as const) {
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
    const id = newRunId('pricing-guidance')
    const lesson = { id: 'own-check', finding: 'f.', runs: ['export-csv', 'import-totals'] }
    appendEvent(store, id, repo, {
      type: 'plan.started',
      slug: 'pricing-guidance',
      idea: 'Guidance',
      workType: 'docs',
      lesson,
    })
    appendEvent(store, id, repo, {
      type: 'pr.merged',
      url: 'u',
      number: 9,
      commit: '1a2b3c4d5e6f',
      // Every build in this test started before this merge.
      mergedAt: '2999-01-01T00:00:00Z',
    })
    const io = () => memoryIo(repo, { ...process.env, WHOLELOOP_HOME: store })

    const text = io()
    expect(await run(['lessons'], text)).toBe(0)
    expect(text.stdout.join('\n')).toContain(
      'Adopted:\n- f. Adopted in pricing-guidance, merged 1a2b3c4 on 2999-01-01.\n  Since then: 0 builds, repeated in none.',
    )
    expect(text.stdout.join('\n')).not.toContain('[own-check]')

    const json = io()
    expect(await run(['lessons', '--json'], json)).toBe(0)
    expect(JSON.parse(json.stdout.join('')).adopted).toEqual([
      {
        pattern: 'own-check',
        finding: 'f.',
        run: 'pricing-guidance',
        merged: '1a2b3c4d5e6f',
        mergedAt: '2999-01-01T00:00:00Z',
        since: 0,
        repeated: [],
        verdict: 'early',
      },
    ])

    const plan = io()
    expect(await run(['plan', 'start', 'trim-names', 'Trim names'], plan)).toBe(0)
    expect(plan.stdout.join('\n')).not.toContain('Lessons from earlier builds here:')
  })
})
