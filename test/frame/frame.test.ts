// A problem is framed before any plan, and the person decides go, hold or drop (#242, #243).
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { runSteps } from '../../src/cost/steps.js'
import { evidenceItems, parseProblem, problemProblems } from '../../src/frame/problem.js'
import { SKILLS } from '../../src/install/skills.js'
import { nextAction } from '../../src/state/next.js'
import { findRun, listRuns } from '../../src/state/runs.js'
import { readRun, readRunFile } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const SLUG = 'slow-report-exports'

const PROBLEM = `---
slug: ${SLUG}
type: problem
---
# Report exports time out for large accounts

## Problem
Accounts with more than a year of data cannot export their monthly report: the export times out.

## Owner
The reports team decides; account administrators feel it.

## Evidence
- Three of the last ten support requests are export timeouts. Source: the support inbox.
- The export endpoint's p95 is 58 seconds against a 60 second limit.
  Source: the service dashboard, last 30 days.

## Unknowns
How many accounts are affected without asking.

## Success measure
No export timeout in the support inbox in the month after release.
`

function project() {
  const store = tempDir()
  const repo = tempRepo()
  const wl = async (...args: string[]) => {
    const out = memoryIo(repo, {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      WHOLELOOP_HOME: store,
    })
    const code = await run(args, out)
    return { code, out: out.stdout.join('\n'), err: out.stderr.join('\n') }
  }
  const write = (text: string) =>
    writeFileSync(join(repo, '.wholeloop', 'work', SLUG, 'problem.md'), text)
  return { store, repo, wl, write }
}

async function framed(text = PROBLEM) {
  const p = project()
  await p.wl('frame', 'start', SLUG, 'Report exports time out for large accounts')
  p.write(text)
  return p
}

describe('wl frame start', () => {
  it('records the problem and prints where to write it, its sections and the next step', async () => {
    const { wl, store, repo } = project()
    const result = await wl('frame', 'start', SLUG, 'Report exports time out')
    expect(result.code).toBe(0)
    expect(result.out).toContain(`Problem: .wholeloop/work/${SLUG}/problem.md`)
    expect(result.out).toContain('Sections: Problem, Owner, Evidence, Unknowns, Success measure')
    expect(result.out).toContain(`then run wl frame decide ${SLUG} go|hold|drop --note "<why>"`)
    const state = findRun(store, repo, SLUG)
    expect(state).toMatchObject({ kind: 'problem', phase: 'framing' })
    expect(readRun(store, state?.id ?? '')[0]).toMatchObject({
      type: 'frame.started',
      slug: SLUG,
      problem: 'Report exports time out',
    })
  })

  it('prints a wholeloop/frame-start@1 object with --json', async () => {
    const { wl } = project()
    const result = await wl('frame', 'start', SLUG, 'Report exports time out', '--json')
    expect(JSON.parse(result.out)).toMatchObject({
      schema: 'wholeloop/frame-start@1',
      slug: SLUG,
      sections: ['Problem', 'Owner', 'Evidence', 'Unknowns', 'Success measure'],
    })
  })

  it.each([
    [['frame', 'start', SLUG], 'Describe the problem'],
    [['frame', 'start', 'Bad Slug', 'x'], 'slug'],
    [['frame', 'pick'], 'Choose start or decide.'],
  ])('refuses %j as a usage error', async (args, message) => {
    const { wl } = project()
    const result = await wl(...args)
    expect(result.code).toBe(2)
    expect(result.err).toContain(message)
  })

  it('refuses a slug whose folder already exists', async () => {
    const { wl } = project()
    await wl('frame', 'start', SLUG, 'Report exports time out')
    const again = await wl('frame', 'start', SLUG, 'Something else')
    expect(again.code).toBe(3)
    expect(again.err).toContain(`Work named ${SLUG} already exists`)
  })
})

describe('wl frame decide', () => {
  it.each([
    ['go', 'go', 'Go ahead with'],
    ['hold', 'on hold', 'Put on hold'],
    ['drop', 'dropped', 'Dropped'],
  ])(
    'records %s with its note and keeps the frame it was taken on',
    async (decision, phase, verb) => {
      const { wl, store, repo } = await framed()
      const result = await wl('frame', 'decide', SLUG, decision, '--note', 'It costs renewals')
      expect(result.code).toBe(0)
      expect(result.out).toContain(`${verb} ${SLUG}: It costs renewals`)
      const state = findRun(store, repo, SLUG)
      expect(state?.phase).toBe(phase)
      expect(readRunFile(store, state?.id ?? '', 'problem.md')).toBe(PROBLEM)
      const last = readRun(store, state?.id ?? '').at(-1)
      expect(last).toMatchObject({ type: 'frame.decided', decision, note: 'It costs renewals' })
    },
  )

  it('points a go to the plan, and a hold to coming back to it', async () => {
    const go = await framed()
    expect((await go.wl('frame', 'decide', SLUG, 'go', '--note', 'Real')).out).toContain(
      'Next: plan it now with',
    )
    const hold = await framed()
    const held = (await hold.wl('frame', 'decide', SLUG, 'hold', '--note', 'Later')).out
    expect(held).toContain(`wl frame decide ${SLUG} go|drop --note "<why>" then.`)
    expect(held).not.toContain('plan it')
    const drop = await framed()
    expect((await drop.wl('frame', 'decide', SLUG, 'drop', '--note', 'Gone')).out).not.toContain(
      'plan it',
    )
  })

  // The person already decided to go ahead, so with chain on the plan follows in the same turn,
  // up to its approval; with chain off the person starts it (#292).
  it.each([
    ['on', 'Next: plan it now with', ', in this turn, up to its approval.', true],
    ['off', 'Next: plan it with', null, false],
  ])('with chain %s, a go says when to plan', async (chain, line, tail, chained) => {
    const { wl } = await framed()
    expect((await wl('config', 'set', 'chain', chain)).code).toBe(0)
    const text = await wl('frame', 'decide', SLUG, 'go', '--note', 'Real')
    expect(text.out).toContain(line)
    if (tail) expect(text.out).toContain(tail)
    else expect(text.out).not.toContain('in this turn')
    const again = await framed()
    await again.wl('config', 'set', 'chain', chain)
    const json = JSON.parse(
      (await again.wl('frame', 'decide', SLUG, 'go', '--note', 'Real', '--json')).out,
    )
    expect(json.chain).toBe(chained)
  })

  it('lets a problem on hold be decided again, and refuses one dropped', async () => {
    const { wl, store, repo } = await framed()
    await wl('frame', 'decide', SLUG, 'hold', '--note', 'Not this quarter')
    expect((await wl('frame', 'decide', SLUG, 'go', '--note', 'Now')).code).toBe(0)
    expect(findRun(store, repo, SLUG)?.phase).toBe('go')
    await wl('frame', 'decide', SLUG, 'drop', '--note', 'Fixed upstream')
    const again = await wl('frame', 'decide', SLUG, 'go', '--note', 'Back')
    expect(again.code).toBe(3)
    expect(again.err).toContain(`${SLUG} was dropped.`)
  })

  it('prints a wholeloop/frame-decide@1 object with --json', async () => {
    const { wl } = await framed()
    const result = await wl('frame', 'decide', SLUG, 'go', '--note', 'Real', '--json')
    expect(JSON.parse(result.out)).toMatchObject({
      schema: 'wholeloop/frame-decide@1',
      slug: SLUG,
      decision: 'go',
      note: 'Real',
      skill: 'wl-plan',
    })
  })

  it.each([
    [
      ['frame', 'decide', SLUG, 'maybe', '--note', 'x'],
      2,
      'The decision must be one of go, hold, drop.',
    ],
    [['frame', 'decide', SLUG, 'go'], 2, 'Say why with --note'],
    [['frame', 'decide', 'no-such-problem', 'go', '--note', 'x'], 3, 'No framed problem named'],
  ])('refuses %j', async (args, code, message) => {
    const { wl } = await framed()
    const result = await wl(...args)
    expect(result.code).toBe(code)
    expect(result.err).toContain(message)
  })

  it('refuses a problem not written yet', async () => {
    const { wl } = project()
    await wl('frame', 'start', SLUG, 'Report exports time out')
    const result = await wl('frame', 'decide', SLUG, 'go', '--note', 'x')
    expect(result.code).toBe(3)
    expect(result.err).toContain('is not written yet')
  })

  it('refuses a frame with a missing section or unsourced evidence, listing each', async () => {
    const text = PROBLEM.replace(/## Unknowns\n.*\n/, '').replace(
      '- Three of the last ten support requests are export timeouts. Source: the support inbox.',
      '- Users hate exports.',
    )
    const { wl, store, repo } = await framed(text)
    const result = await wl('frame', 'decide', SLUG, 'go', '--note', 'x')
    expect(result.code).toBe(3)
    expect(result.err).toContain('- Fill in ## Unknowns.')
    expect(result.err).toContain(
      '- Say where this evidence comes from, after "Source:": Users hate exports.',
    )
    expect(findRun(store, repo, SLUG)?.phase).toBe('framing')
  })
})

describe('the problem document', () => {
  it('folds continuation lines into their evidence item', () => {
    const items = evidenceItems(parseProblem(PROBLEM).sections.get('Evidence') ?? '')
    expect(items).toHaveLength(2)
    expect(items[1]).toContain('Source: the service dashboard')
    expect(problemProblems(parseProblem(PROBLEM))).toEqual([])
  })

  it('asks for items when the evidence is prose', () => {
    const text = PROBLEM.replace(
      /## Evidence\n[\s\S]*?\n## Unknowns/,
      '## Evidence\nPeople complain.\n\n## Unknowns',
    )
    expect(problemProblems(parseProblem(text))).toContain(
      'List the evidence as items, one per finding.',
    )
  })
})

describe('a problem among the other work', () => {
  it('shows in wl status by phase, with the decision note', async () => {
    const { wl } = await framed()
    expect((await wl('status')).out).toMatch(
      new RegExp(`${SLUG}\\s+framing\\s+problem being framed`),
    )
    await wl('frame', 'decide', SLUG, 'hold', '--note', 'Not this quarter')
    expect((await wl('status')).out).toMatch(new RegExp(`${SLUG}\\s+on hold\\s+Not this quarter`))
  })

  it('is the next step while framed or decided go, and not while on hold', async () => {
    const { wl, store, repo } = await framed()
    const next = () => nextAction(listRuns(store, { repo }), () => false).action
    expect(next()).toMatchObject({ kind: 'frame', slug: SLUG, ready: false })
    expect(next().command).toBe(`wl frame decide ${SLUG} go|hold|drop --note "<why>"`)
    await wl('frame', 'decide', SLUG, 'go', '--note', 'Real')
    expect(next()).toMatchObject({ kind: 'plan', slug: SLUG, skill: 'wl-plan' })
    await wl('frame', 'decide', SLUG, 'hold', '--note', 'Later')
    expect(next()).toMatchObject({ kind: 'idea', slug: null })
  })

  it('counts framing as a step of its own in wl cost', async () => {
    const { wl, store, repo } = await framed()
    await wl('frame', 'decide', SLUG, 'go', '--note', 'Real')
    const steps = runSteps(readRun(store, findRun(store, repo, SLUG)?.id ?? ''))
    expect(steps.map((step) => step.name)).toEqual(['frame'])
  })

  it.each([
    [['build', 'start', SLUG], 'is a framed problem, not a change.'],
    [['plan', 'approve', SLUG], 'is a framed problem: it is decided, not approved.'],
    [['learn', SLUG], 'is a framed problem, not a change.'],
  ])('is refused by %j', async (args, message) => {
    const { wl } = await framed()
    const result = await wl(...args)
    expect(result.code).toBe(3)
    expect(result.err).toContain(message)
  })

  it('reports the framing in wl cost without a client session', async () => {
    const { wl } = await framed()
    const result = await wl('cost', SLUG)
    expect(result.code).toBe(0)
    expect(result.out).toContain('frame')
  })
})

it('installs wl-frame with the other skills for every client', () => {
  // The conformance suite installs and checks every embedded skill for each registered adapter.
  expect(Object.keys(SKILLS)).toContain('wl-frame')
  expect(existsSync(join('skills', 'wl-frame', 'references', 'framing-guide.md'))).toBe(true)
})
