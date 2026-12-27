// A plan's spend is measured against its budget from the client's own records, checked between
// steps and reported at approval, which it never refuses (#266, #267).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { projectFolder } from '../../adapters/claude/sessions.js'
import { run } from '../../src/cli/run.js'
import { PLAN_WRITE_AT, standing, WRITE_UP_AT } from '../../src/cost/budget.js'
import { plannedLine, splitSpend, writingMedian } from '../../src/plan/budget.js'
import { repoRoot } from '../../src/shared/git.js'
import type { RunState } from '../../src/state/run-state.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, readRun } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const SLUG = 'tidy-export-titles'
const SESSION = 'feed0004-session'

const SPEC = `---
slug: ${SLUG}
type: feat
---
# Tidy export titles

## Goal
Export titles have no repeated spaces.

## Acceptance criteria
- [ ] Repeated spaces collapse — checked by command "node --test"

## Checks
- npm test
`

const lines = (entries: unknown[]) => `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`
const ago = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString()

/** A repository, a store and a client session in which the plan ran, `outputs` tokens each. */
function project(outputs: number[] = [], recorded = true) {
  const store = tempDir()
  const repo = tempRepo({ 'package.json': JSON.stringify({ scripts: { test: 'node --test' } }) })
  const root = repoRoot(repo) ?? repo
  const config = tempDir()
  const folder = join(config, 'projects', projectFolder(root))
  if (recorded) {
    mkdirSync(folder, { recursive: true })
    const opener = {
      type: 'user',
      timestamp: ago(120),
      message: {
        role: 'user',
        content:
          '<command-message>wl-plan</command-message>\n<command-name>/wl-plan</command-name>',
      },
    }
    const answers = outputs.map((output, index) => ({
      type: 'assistant',
      timestamp: ago(110 - index),
      message: {
        id: `r${index}`,
        role: 'assistant',
        content: [{ type: 'text', text: 'Reading.' }],
        usage: { input_tokens: 1, output_tokens: output },
      },
    }))
    writeFileSync(join(folder, `${SESSION}.jsonl`), lines([opener, ...answers]))
  }
  const wl = async (...args: string[]) => {
    const io = memoryIo(repo, {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      WHOLELOOP_HOME: store,
      CLAUDE_CONFIG_DIR: config,
      ...(recorded ? { CLAUDE_CODE_SESSION_ID: SESSION } : {}),
    })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  /** The person's answer, a second after now so it follows every event so far (#275). */
  const speak = () =>
    appendFileSync(
      join(folder, `${SESSION}.jsonl`),
      lines([
        {
          type: 'user',
          timestamp: new Date(Date.now() + 1000).toISOString(),
          message: { role: 'user', content: 'Approved.' },
        },
      ]),
    )
  /** A response of `output` tokens after every event so far, such as writing the spec (#283). */
  let later = 0
  const respond = (output: number) =>
    appendFileSync(
      join(folder, `${SESSION}.jsonl`),
      lines([
        {
          type: 'assistant',
          timestamp: new Date(Date.now() + 500 + later++).toISOString(),
          message: {
            id: `w${later}`,
            role: 'assistant',
            content: [{ type: 'text', text: 'Writing.' }],
            usage: { input_tokens: 1, output_tokens: output },
          },
        },
      ]),
    )
  return { store, repo, wl, speak, respond }
}

describe('the write-up threshold (#277)', () => {
  it.each([
    [4999, WRITE_UP_AT, 'under'],
    [4999, PLAN_WRITE_AT, 'under'],
    [5000, PLAN_WRITE_AT, 'near'],
    [7999, WRITE_UP_AT, 'under'],
    [7999, PLAN_WRITE_AT, 'near'],
    [8000, WRITE_UP_AT, 'near'],
    [10000, PLAN_WRITE_AT, 'over'],
  ] as const)('%i of 10k at %d is %s', (spent, writeAt, expected) => {
    expect(standing(spent, 10000, writeAt)).toBe(expected)
  })

  it('stays at 80% for research', () => {
    expect(standing(7000, 10000)).toBe('under')
  })
})

describe('wl plan check', () => {
  it.each([
    [
      '10k',
      'Spent: 3.0k of 10.0k output tokens.',
      "as soon as the person's answers are in",
      'under',
    ],
    ['7k', 'Spent: 3.0k of 7.0k output tokens.', 'Next: keep planning', 'under'],
    ['6k', 'Spent: 3.0k of 6.0k output tokens.', 'Next: write the spec now', 'near'],
    ['3500', 'Spent: 3.0k of 3.5k output tokens.', 'Read nothing more unless', 'near'],
    ['3k', 'Spent: 3.0k of 3.0k output tokens, over budget.', 'Next: stop exploring.', 'over'],
  ])(
    'with a budget of %s, reads the spend from the session records',
    async (budget, head, next, expected) => {
      const { wl, store, repo } = project([1000, 2000])
      await wl('config', 'set', 'plan-budget', budget)
      expect((await wl('plan', 'start', SLUG, 'Tidy export titles')).out).toContain(
        `Budget: ${head.split(' of ')[1]?.split(' ')[0]} output tokens; check with wl plan check ${SLUG}`,
      )
      const result = await wl('plan', 'check', SLUG)
      expect(result.code, result.err).toBe(0)
      expect(result.out).toContain(head)
      expect(result.out).toContain(next)
      const json = JSON.parse((await wl('plan', 'check', SLUG, '--json')).out)
      expect(json).toMatchObject({ schema: 'wholeloop/plan-check@1', spent: 3000 })
      expect(json.standing).toBe(expected)
      const state = findRun(store, repo, SLUG)
      expect(state?.planBudget?.spent).toBe(3000)
      expect(readRun(store, state?.id ?? '').at(-1)).toMatchObject({
        type: 'plan.checked',
        spent: 3000,
        writeAt: 0.5,
        session: { client: 'claude', id: SESSION },
      })
    },
  )

  it('keeps the budget the plan started with', async () => {
    const { wl } = project([1000])
    await wl('plan', 'start', SLUG, 'Tidy export titles')
    await wl('config', 'set', 'plan-budget', '1k')
    expect((await wl('plan', 'check', SLUG)).out).toContain('Spent: 1.0k of 10.0k output tokens.')
  })

  it('records the spend of an invalid spec and waits to request approval until it is fixed', async () => {
    const { wl, store, repo } = project([1000, 2000])
    await wl('plan', 'start', SLUG, 'Tidy export titles')
    writeFileSync(specPath(repo, SLUG), SPEC.replace('checked by command', 'verified by command'))
    const checked = await wl('plan', 'check', SLUG)
    const approved = await wl('plan', 'approve', SLUG)
    expect(checked.code).toBe(1)
    expect(approved.code).toBe(3)
    expect(checked.err.split('\nNext:')[0]).toBe(approved.err.split('\nNext:')[0])
    expect(checked.err).toContain('does not end with a recognised check')
    expect(checked.err).toContain(`run wl plan check ${SLUG} again`)
    expect(checked.out).not.toContain('To approve:')
    const id = findRun(store, repo, SLUG)?.id ?? ''
    expect(readRun(store, id).at(-1)).toMatchObject({ type: 'plan.checked', spent: 3000 })
    expect(readRun(store, id).at(-1)).not.toHaveProperty('approvalHash')
    const json = await wl('plan', 'check', SLUG, '--json')
    expect(json.code).toBe(1)
    expect(JSON.parse(json.out)).toMatchObject({ schema: 'wholeloop/error@1', code: 1 })
    writeFileSync(specPath(repo, SLUG), SPEC)
    const valid = await wl('plan', 'check', SLUG)
    expect(valid.code, valid.err).toBe(0)
    expect(valid.out).toContain('Spent: 3.0k of 10.0k output tokens.')
    expect(valid.out).toContain(`To approve: .wholeloop/work/${SLUG}/spec.md`)
    expect(readRun(store, id).at(-1)).toMatchObject({
      type: 'plan.checked',
      spent: 3000,
      approvalHash: expect.any(String),
    })
  })

  it('says when the budget cannot be checked', async () => {
    const { wl, store, repo } = project([], false)
    await wl('plan', 'start', SLUG, 'Tidy export titles')
    const result = await wl('plan', 'check', SLUG)
    expect(result.code).toBe(0)
    expect(result.out).toContain('The budget of 10.0k output tokens cannot be checked here')
    expect(result.out).toContain('Next: keep the plan short')
    expect(findRun(store, repo, SLUG)?.planBudget?.spent).toBeNull()
  })

  it('uses the PRD budget and counts exploration while the skeleton is untouched', async () => {
    const { wl, repo, store } = project([14000])
    const start = await wl('plan', 'start', SLUG, '--type', 'initiative', 'Tidy export titles')
    expect(start.out).toContain('Budget: 25.0k output tokens')
    await wl('config', 'set', 'prd-budget', '30k')
    const check = await wl('plan', 'check', SLUG)
    expect(check.out).toContain('Spent: 14.0k of 25.0k output tokens')
    expect(check.out).toContain('Next: write the PRD now')
    const state = findRun(store, repo, SLUG)
    expect(readRun(store, state?.id ?? '').at(-1)).toMatchObject({ written: false })
    const later = await wl(
      'plan',
      'start',
      'other-initiative',
      '--type',
      'initiative',
      'Other work',
    )
    expect(later.out).toContain('Budget: 30.0k output tokens')
  })

  it.each([
    [['plan', 'check'], 2, 'Name one plan.'],
    [['plan', 'check', 'no-such-plan'], 3, 'No plan named no-such-plan here.'],
  ])('refuses %j', async (args, code, message) => {
    const { wl } = project()
    const result = await wl(...args)
    expect(result.code).toBe(code)
    expect(result.err).toContain(message)
  })

  it('requests approval of a revision without counting it against the original plan', async () => {
    const { wl, repo, speak } = project([1000])
    await wl('plan', 'start', SLUG, 'Tidy export titles')
    writeFileSync(specPath(repo, SLUG), SPEC)
    speak()
    expect((await wl('plan', 'approve', SLUG)).code).toBe(0)
    writeFileSync(specPath(repo, SLUG), `${SPEC}\n## Context\nThe feed also uses titles.\n`)
    const result = await wl('plan', 'check', SLUG)
    expect(result.code, result.err).toBe(0)
    expect(result.out).toContain('show the person the revised spec')
    expect(result.out).not.toContain('Spent:')
  })
})

describe('the spend at approval', () => {
  it.each([
    ['within', '10k', 'Planned in 3.0k of 10.0k output tokens.'],
    ['over', '2k', 'Planned in 3.0k of 2.0k output tokens, over its budget.'],
  ])('is reported %s the budget, and the plan is approved', async (_name, budget, line) => {
    const { wl, store, repo, speak } = project([1000, 2000])
    await wl('config', 'set', 'plan-budget', budget)
    await wl('plan', 'start', SLUG, 'Tidy export titles')
    writeFileSync(specPath(repo, SLUG), SPEC)
    speak()
    const approved = await wl('plan', 'approve', SLUG)
    expect(approved.code, approved.err).toBe(0)
    expect(approved.out.split('\n')[0]).toBe(line)
    expect(findRun(store, repo, SLUG)).toMatchObject({
      phase: 'approved',
      planBudget: { spent: 3000 },
    })
  })

  it('is in the JSON, and left out of the text when nothing was recorded', async () => {
    const { wl, repo } = project([], false)
    await wl('plan', 'start', SLUG, 'Tidy export titles')
    writeFileSync(specPath(repo, SLUG), SPEC)
    const approved = JSON.parse((await wl('plan', 'approve', SLUG, '--json')).out)
    expect(approved).toMatchObject({ spent: null, budget: 10000 })
    expect(plannedLine(null, 10000)).toBeNull()
    expect(plannedLine(0, 10000)).toBeNull()
  })
})

describe('exploring and writing (#282, #283)', () => {
  it.each([
    [9000, 6000, { exploring: 6000, writing: 3000 }],
    [9000, null, null],
    [9000, undefined, null],
    [null, 6000, null],
    [5000, 6000, null],
  ] as const)('splits %s at %s', (spent, explored, expected) => {
    expect(splitSpend(spent, explored)).toEqual(expected)
  })

  it('records whether the file exists, and reports both spends once it does', async () => {
    const { wl, store, repo, respond, speak } = project([1000, 2000])
    await wl('plan', 'start', SLUG, 'Tidy export titles')
    expect((await wl('plan', 'check', SLUG)).out).toContain('Spent: 3.0k of 10.0k')
    writeFileSync(specPath(repo, SLUG), SPEC)
    respond(4000)
    const text = await wl('plan', 'check', SLUG)
    expect(text.out).toBe(
      [
        'Exploring: 3.0k of 10.0k output tokens.',
        'Writing so far: 4.0k.',
        `To approve: .wholeloop/work/${SLUG}/spec.md`,
        'Goal: Export titles have no repeated spaces.',
        'Criteria:',
        '1. Repeated spaces collapse — checked by command "node --test"',
        'Next: finish the spec and ask the person to approve it.',
      ].join('\n'),
    )
    const json = JSON.parse((await wl('plan', 'check', SLUG, '--json')).out)
    expect(json).toMatchObject({
      exploring: 3000,
      writing: 4000,
      standing: 'under',
      approve: {
        file: `.wholeloop/work/${SLUG}/spec.md`,
        goal: 'Export titles have no repeated spaces.',
        criteria: ['Repeated spaces collapse — checked by command "node --test"'],
        assumptions: [],
        questions: [],
      },
    })
    const id = findRun(store, repo, SLUG)?.id ?? ''
    expect(
      readRun(store, id)
        .filter((e) => e.type === 'plan.checked')
        .map((e) => 'written' in e && e.written),
    ).toEqual([false, true, true])
    speak()
    const approved = await wl('plan', 'approve', SLUG)
    expect(approved.out.split('\n')[0]).toBe(
      'Planned in 7.0k: 3.0k exploring, within its budget of 10.0k, and 4.0k writing the spec.',
    )
    expect(readRun(store, id).at(-1)).toMatchObject({
      type: 'plan.approved',
      spent: 7000,
      exploring: 3000,
      writing: 4000,
    })
  })

  it('says when exploring went over the budget', () => {
    expect(plannedLine(9000, 2000, { exploring: 3000, writing: 6000 })).toBe(
      'Planned in 9.0k: 3.0k exploring, over its budget of 2.0k, and 6.0k writing the spec.',
    )
  })

  it('reports the total as before when no check ran before the file', async () => {
    const { wl, repo, speak } = project([1000, 2000])
    await wl('plan', 'start', SLUG, 'Tidy export titles')
    writeFileSync(specPath(repo, SLUG), SPEC)
    const check = (await wl('plan', 'check', SLUG)).out
    expect(check).toContain('Spent: 3.0k of 10.0k')
    expect(check).toContain('Goal: Export titles have no repeated spaces.')
    speak()
    expect((await wl('plan', 'approve', SLUG)).out.split('\n')[0]).toBe(
      'Planned in 3.0k of 10.0k output tokens.',
    )
  })

  it('notes the initiative file for an initiative', async () => {
    const { wl, store, repo } = project([1000])
    await wl('plan', 'start', SLUG, '--type', 'initiative', 'Tidy export titles')
    await wl('plan', 'check', SLUG)
    const id = findRun(store, repo, SLUG)?.id ?? ''
    expect(readRun(store, id).at(-1)).toMatchObject({ type: 'plan.checked', written: false })
  })

  const planned = (writing: number | null, kind: RunState['kind'] = 'change') =>
    ({ kind, planBudget: { budget: 10000, spent: 1, writing } }) as RunState

  it.each([
    [[4000, 9000], null],
    [[4000, 9000, 6000], { median: 6000, plans: 3 }],
    [[4000, 9000, 6000, 8000], { median: 7000, plans: 4 }],
    [[4000, null, 9000, 6000], { median: 6000, plans: 3 }],
  ])('takes the median writing of %j', (spends, expected) => {
    expect(writingMedian(spends.map((writing) => planned(writing)))).toEqual(expected)
  })

  it('prints what writing has cost here at plan start', async () => {
    const { wl, store, repo } = project()
    for (const [index, writing] of [4000, 9000, 6000].entries()) {
      const id = `earlier-${index}`
      appendEvent(store, id, repoRoot(repo) ?? repo, {
        type: 'plan.started',
        slug: id,
        budget: 10000,
      })
      appendEvent(store, id, repoRoot(repo) ?? repo, {
        type: 'plan.approved',
        hash: 'h',
        spent: writing + 3000,
        budget: 10000,
        exploring: 3000,
        writing,
      })
    }
    const started = await wl('plan', 'start', SLUG, 'Tidy export titles')
    expect(started.out).toContain(
      'Writing a spec here has cost a median of 6.0k over the last 3 plans.',
    )
    const json = JSON.parse((await wl('plan', 'start', 'other-slug', 'Other', '--json')).out)
    expect(json.writingMedian).toEqual({ median: 6000, plans: 3 })
  })
})
