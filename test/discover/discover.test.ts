// A question is researched into a sourced brief within a budget measured from the client's own
// records, then finished (#254, #255).
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { projectFolder } from '../../adapters/claude/sessions.js'
import { run } from '../../src/cli/run.js'
import { standing } from '../../src/cost/budget.js'
import { runSteps } from '../../src/cost/steps.js'
import { briefProblems, parseBrief } from '../../src/discover/brief.js'
import { SKILLS } from '../../src/install/skills.js'
import { repoRoot } from '../../src/shared/git.js'
import { findRun, listRuns } from '../../src/state/runs.js'
import { readRun, readRunFile } from '../../src/state/store.js'
import { nextAction } from '../../src/status/next.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const SLUG = 'card-component-usage'
const SESSION = 'feed0003-session'

const BRIEF = `---
slug: ${SLUG}
type: brief
---
# Which pages still render the old card component?

## Question
Which pages still render the old card component, before anyone plans its removal?

## Answer
Twelve of forty pages, all under the archive; confirmed for the pages folder only.

## Findings
- Twelve of the forty pages import the old card. Source: a search of the pages folder.
- The archive layout wraps every card it renders.
  Source: the archive layout, lines 10 to 30.

## Unknowns
Whether any page builds a card at run time: reading the content loader would tell.
`

const lines = (entries: unknown[]) => `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`
const ago = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString()

/** A repository, a store and a client session in which the research ran, `outputs` tokens each. */
function project(outputs: number[] = [], recorded = true) {
  const store = tempDir()
  const repo = tempRepo()
  const root = repoRoot(repo) ?? repo
  const config = tempDir()
  if (recorded) {
    const folder = join(config, 'projects', projectFolder(root))
    mkdirSync(folder, { recursive: true })
    const opener = {
      type: 'user',
      timestamp: ago(120),
      message: {
        role: 'user',
        content:
          '<command-message>wl-discover</command-message>\n<command-name>/wl-discover</command-name>',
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
  const write = (text: string) =>
    writeFileSync(join(repo, '.wholeloop', 'work', SLUG, 'brief.md'), text)
  return { store, repo, wl, write }
}

describe('the brief', () => {
  it('is finished when every section is there and every finding names its source', () => {
    expect(briefProblems(parseBrief(BRIEF))).toEqual([])
  })

  it.each([
    ['a missing section', BRIEF.replace(/## Unknowns[\s\S]*$/, ''), 'Fill in ## Unknowns.'],
    [
      'a finding without a source',
      BRIEF.replace(' Source: a search of the pages folder.', ''),
      'Say where this finding comes from, after "Source:": Twelve of the forty pages import the old card.',
    ],
    ['no title', BRIEF.replace(/^# .*$/m, ''), 'Add a title: the question in one line.'],
  ])('reports %s', (_name, text, problem) => {
    expect(briefProblems(parseBrief(text))).toContain(problem)
  })
})

describe('the budget', () => {
  it.each([
    [1000, 10000, 'under'],
    [8000, 10000, 'near'],
    [10000, 10000, 'over'],
    [null, 10000, 'unknown'],
  ] as const)('%s of %s is %s', (spent, budget, expected) => {
    expect(standing(spent, budget)).toBe(expected)
  })

  it.each([
    ['30000', 30000],
    ['12k', 12000],
  ])('accepts research-budget %s', async (value, tokens) => {
    const { wl } = project()
    expect((await wl('config', 'set', 'research-budget', value)).code).toBe(0)
    const started = await wl('discover', 'start', SLUG, 'Which pages use the old card?', '--json')
    expect(JSON.parse(started.out).budget).toBe(tokens)
  })

  it.each(['0', 'many', '1.5k'])('refuses research-budget %s', async (value) => {
    const { wl } = project()
    const result = await wl('config', 'set', 'research-budget', value)
    expect(result.code).toBe(3)
    expect(result.err).toContain('research-budget must be a whole number of output tokens')
  })
})

describe('wl discover start', () => {
  it('records the question with its budget and prints the brief, its sections and the next step', async () => {
    const { wl, store, repo } = project()
    const result = await wl('discover', 'start', SLUG, 'Which pages use the old card?')
    expect(result.code).toBe(0)
    expect(result.out).toContain(`Brief: .wholeloop/work/${SLUG}/brief.md`)
    expect(result.out).toContain('Sections: Question, Answer, Findings, Unknowns')
    expect(result.out).toContain('Budget: 30.0k output tokens (research-budget)')
    expect(result.out).toContain(`run wl discover check ${SLUG} between rounds`)
    const state = findRun(store, repo, SLUG)
    expect(state).toMatchObject({
      kind: 'question',
      phase: 'researching',
      research: { question: 'Which pages use the old card?', budget: 30000, spent: null },
    })
  })

  it.each([
    [['discover', 'start', SLUG], 'Ask the question'],
    [['discover', 'start', 'Bad Slug', 'x'], 'slug'],
    [['discover', 'look'], 'Choose start, angle, run, ask, check or finish.'],
  ])('refuses %j as a usage error', async (args, message) => {
    const { wl } = project()
    const result = await wl(...args)
    expect(result.code).toBe(2)
    expect(result.err).toContain(message)
  })

  it('refuses a slug whose folder already exists', async () => {
    const { wl } = project()
    await wl('discover', 'start', SLUG, 'Which pages use the old card?')
    const again = await wl('discover', 'start', SLUG, 'Something else')
    expect(again.code).toBe(3)
    expect(again.err).toContain(`Work named ${SLUG} already exists`)
  })
})

describe('wl discover check', () => {
  it.each([
    ['10k', 'Spent: 3.0k of 10.0k output tokens.', 'Next: keep researching', 'under'],
    ['3500', 'Spent: 3.0k of 3.5k output tokens.', 'Next: start writing up the brief now', 'near'],
    ['3k', 'Spent: 3.0k of 3.0k output tokens, over budget.', 'Next: stop researching.', 'over'],
  ])(
    'with a budget of %s, reads the spend from the session records',
    async (budget, head, next, expected) => {
      const { wl, store, repo } = project([1000, 2000])
      await wl('config', 'set', 'research-budget', budget)
      await wl('discover', 'start', SLUG, 'Which pages use the old card?')
      const result = await wl('discover', 'check', SLUG)
      expect(result.code).toBe(0)
      expect(result.out).toContain(head)
      expect(result.out).toContain(next)
      const json = JSON.parse((await wl('discover', 'check', SLUG, '--json')).out)
      expect(json).toMatchObject({ schema: 'wholeloop/discover-check@1', spent: 3000 })
      expect(json.standing).toBe(expected)
      const state = findRun(store, repo, SLUG)
      expect(state?.research?.spent).toBe(3000)
      expect(readRun(store, state?.id ?? '').at(-1)).toMatchObject({
        type: 'discover.checked',
        spent: 3000,
        session: { client: 'claude', id: SESSION },
      })
    },
  )

  it('says when the budget cannot be checked, and keeps to a fixed number of rounds', async () => {
    const { wl, store, repo } = project([], false)
    await wl('discover', 'start', SLUG, 'Which pages use the old card?')
    const result = await wl('discover', 'check', SLUG)
    expect(result.code).toBe(0)
    expect(result.out).toContain('The budget of 30.0k output tokens cannot be checked here')
    expect(result.out).toContain('Next: keep to 3 research rounds in all')
    expect(findRun(store, repo, SLUG)?.research?.spent).toBeNull()
  })

  it('refuses work that is not a researched question', async () => {
    const { wl } = project()
    const result = await wl('discover', 'check', 'no-such-question')
    expect(result.code).toBe(3)
    expect(result.err).toContain('No researched question named no-such-question here.')
  })
})

describe('wl discover finish', () => {
  it('records the brief with what it spent and keeps the brief it was finished on', async () => {
    const { wl, write, store, repo } = project([1000, 2000])
    await wl('discover', 'start', SLUG, 'Which pages use the old card?')
    write(BRIEF)
    const result = await wl('discover', 'finish', SLUG)
    expect(result.code, result.err).toBe(0)
    expect(result.out).toContain(
      `Brief finished: .wholeloop/work/${SLUG}/brief.md (2 findings, 1 unknown; spent 3.0k of 30.0k output tokens)`,
    )
    expect(result.out).toContain('Nothing else is needed.')
    const state = findRun(store, repo, SLUG)
    expect(state).toMatchObject({ phase: 'briefed', research: { spent: 3000 } })
    expect(readRunFile(store, state?.id ?? '', 'brief.md')).toBe(BRIEF)
    const again = await wl('discover', 'check', SLUG)
    expect(again.code).toBe(3)
    expect(again.err).toContain(`${SLUG} is already briefed.`)
  })

  it('refuses a brief that is missing or incomplete, with what to fix', async () => {
    const { wl, write } = project()
    await wl('discover', 'start', SLUG, 'Which pages use the old card?')
    const missing = await wl('discover', 'finish', SLUG)
    expect(missing.code).toBe(3)
    expect(missing.err).toContain('is not written yet')
    write(BRIEF.replace(' Source: a search of the pages folder.', ''))
    const unsourced = await wl('discover', 'finish', SLUG)
    expect(unsourced.code).toBe(3)
    expect(unsourced.err).toContain('The brief cannot be finished yet:')
    expect(unsourced.err).toContain('Say where this finding comes from')
  })

  it('prints a wholeloop/discover-finish@1 object with --json', async () => {
    const { wl, write } = project([500])
    await wl('discover', 'start', SLUG, 'Which pages use the old card?')
    write(BRIEF)
    const result = await wl('discover', 'finish', SLUG, '--json')
    expect(JSON.parse(result.out)).toMatchObject({
      schema: 'wholeloop/discover-finish@1',
      slug: SLUG,
      spent: 500,
      budget: 30000,
      standing: 'under',
    })
  })
})

describe('a question in the loop', () => {
  it('shows in wl status while researched and once briefed, with what it spent', async () => {
    const { wl, write } = project([1000, 2000])
    await wl('discover', 'start', SLUG, 'Which pages use the old card?')
    expect((await wl('status')).out).toContain('question being researched, budget 30.0k')
    await wl('discover', 'check', SLUG)
    expect((await wl('status')).out).toContain(
      'question being researched, spent 3.0k of 30.0k output tokens',
    )
    write(BRIEF)
    await wl('discover', 'finish', SLUG)
    expect((await wl('status')).out).toMatch(
      /answered\s+\d+ findings?, \d+ unknowns?, spent 3\.0k of 30\.0k/,
    )
  })

  it('is the next thing while being researched, and waits for nobody once briefed', async () => {
    const { wl, write, store, repo } = project()
    await wl('discover', 'start', SLUG, 'Which pages use the old card?')
    const runs = () => listRuns(store, { repo: repoRoot(repo) ?? repo })
    expect(nextAction(runs(), () => false).action).toMatchObject({
      kind: 'discover',
      slug: SLUG,
      command: `wl discover finish ${SLUG}`,
    })
    write(BRIEF)
    await wl('discover', 'finish', SLUG)
    expect(nextAction(runs(), () => false).action.kind).toBe('idea')
    const [run] = JSON.parse((await wl('status', '--json')).out).runs
    expect(run).toMatchObject({ phase: 'briefed', group: 'other' })
    // What the person looks at first says nothing about it, and neither does the factory.
    for (const args of [['status'], [], ['factory', 'report']])
      expect((await wl(...args)).out).not.toMatch(/Waiting for|wl drop|wl discover/)
  })

  it('reports the research as its own step in wl cost', async () => {
    const { wl, store, repo } = project([1000, 2000])
    await wl('discover', 'start', SLUG, 'Which pages use the old card?')
    await wl('discover', 'check', SLUG)
    const state = findRun(store, repo, SLUG)
    expect(runSteps(readRun(store, state?.id ?? '')).map((step) => step.kind)).toEqual(['discover'])
    const cost = await wl('cost', SLUG)
    expect(cost.code, cost.err).toBe(0)
    expect(cost.out).toMatch(/discover .* 3\.0k/)
  })

  it('cannot be approved, built or learned: it ends in a brief', async () => {
    const { wl } = project()
    await wl('discover', 'start', SLUG, 'Which pages use the old card?')
    const approve = await wl('plan', 'approve', SLUG)
    expect(approve.code).toBe(3)
    expect(approve.err).toContain('is a researched question')
    const build = await wl('build', 'start', SLUG)
    expect(build.code).toBe(3)
    expect(build.err).toContain('is a researched question, not a change.')
  })

  it('is installed with the other skills', () => {
    expect(Object.keys(SKILLS)).toContain('wl-discover')
  })
})
