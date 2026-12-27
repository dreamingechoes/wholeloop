// A frame or a plan starts from a finished brief, carrying its findings with their sources, and
// the link shows both ways (#256).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { repoRoot } from '../../src/shared/git.js'
import { findRun, listRuns } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { nextAction } from '../../src/status/next.js'
import { initiativePath } from '../../src/workspace/paths.js'
import { memoryIo } from '../helpers/io.js'
import { prdFields } from '../helpers/prd.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const BRIEF_SLUG = 'card-component-usage'

const BRIEF = `---
slug: ${BRIEF_SLUG}
type: brief
---
# Which pages still render the old card component?

## Question
Which pages still render the old card component?

## Answer
Twelve of forty pages, all under the archive.

## Findings
- Twelve of the forty pages import the old card. Source: a search of the pages folder.

## Unknowns
Whether any page builds a card at run time.
`

function project() {
  const store = tempDir()
  const repo = tempRepo()
  const wl = async (...args: string[]) => {
    const io = memoryIo(repo, {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      WHOLELOOP_HOME: store,
    })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const write = (slug: string, file: string, text: string) =>
    writeFileSync(join(repo, '.wholeloop', 'work', slug, file), text)
  const runs = () => listRuns(store, { repo: repoRoot(repo) ?? repo })
  return { store, repo, wl, write, runs }
}

async function briefed(finish = true) {
  const p = project()
  await p.wl('discover', 'start', BRIEF_SLUG, 'Which pages use the old card?')
  p.write(BRIEF_SLUG, 'brief.md', BRIEF)
  if (finish) await p.wl('discover', 'finish', BRIEF_SLUG)
  return p
}

const CONTEXT = [
  `From: ${BRIEF_SLUG} (brief)`,
  'Question: Which pages still render the old card component?',
  'Answer: Twelve of forty pages, all under the archive.',
  'Findings:',
  '- Twelve of the forty pages import the old card. Source: a search of the pages folder.',
  'Unknowns: Whether any page builds a card at run time.',
]

describe('starting from a brief', () => {
  it.each([
    [
      'a frame',
      ['frame', 'start', 'old-cards-linger', '--from', BRIEF_SLUG, 'Old cards linger'],
      'Evidence: keep the findings that bear on this problem',
      'problem',
    ],
    [
      'a change',
      ['plan', 'start', 'remove-old-cards', '--from', BRIEF_SLUG, 'Remove the old card'],
      'Open points: ask the person about the unknowns',
      'change',
    ],
    [
      'an initiative',
      [
        'plan',
        'start',
        'retire-old-cards',
        '--type',
        'initiative',
        '--from',
        BRIEF_SLUG,
        'Retire the old card',
      ],
      'Open points: ask the person about the unknowns',
      'initiative',
    ],
  ])('prints the brief for %s and records where it came from', async (_name, args, hint, kind) => {
    const { wl, store, repo } = await briefed()
    const result = await wl(...args)
    expect(result.code, result.err).toBe(0)
    for (const line of CONTEXT) expect(result.out).toContain(line)
    expect(result.out).toContain(hint)
    const started = findRun(store, repo, args[2] ?? '')
    expect(started).toMatchObject({ kind, from: { slug: BRIEF_SLUG } })
    expect(readRun(store, started?.id ?? '')[0]).toMatchObject({
      from: { slug: BRIEF_SLUG },
    })
    const json = await wl(...args.map((arg) => (arg === args[2] ? `${arg}-json` : arg)), '--json')
    expect(JSON.parse(json.out).from).toMatchObject({
      kind: 'brief',
      slug: BRIEF_SLUG,
      findings: [
        'Twelve of the forty pages import the old card. Source: a search of the pages folder.',
      ],
    })
  })

  it('seeds the PRD problem from the brief and gives the approved problem to its slices', async () => {
    const { wl, write, repo } = await briefed()
    await wl('plan', 'start', 'retire-old-cards', '--type', 'initiative', '--from', BRIEF_SLUG, 'x')
    expect(readFileSync(initiativePath(repo, 'retire-old-cards'), 'utf8')).toContain(
      '## Problem\nTwelve',
    )
    write(
      'retire-old-cards',
      'initiative.md',
      `---
slug: retire-old-cards
type: initiative
status: draft
---
# Retire the old card

${prdFields('Twelve pages use the old card.', 'The archive uses the replacement card.')}
## Goal
No page renders the old card.

## Context
Twelve pages use it.

## Slices
- [ ] swap-archive-cards (refactor): The archive renders the new card.
- [ ] delete-old-card (chore): The old card is deleted.

## Out of scope
- New card styles.

## Open questions
`,
    )
    expect((await wl('plan', 'approve', 'retire-old-cards')).code).toBe(0)
    const slice = await wl(
      'plan',
      'start',
      'swap-archive-cards',
      '--in',
      'retire-old-cards',
      'The archive renders the new card',
    )
    expect(slice.code, slice.err).toBe(0)
    expect(slice.out).toContain('PRD Problem: Twelve pages use the old card.')
  })

  it.each([
    [false, `${BRIEF_SLUG} is still being researched.`],
    [true, `No brief named no-such-brief here.`],
  ])('refuses a brief that is unfinished or unknown (finished: %s)', async (finish, message) => {
    const { wl } = await briefed(finish)
    const name = finish ? 'no-such-brief' : BRIEF_SLUG
    const frame = await wl('frame', 'start', 'old-cards-linger', '--from', name, 'Old cards')
    expect(frame.code).toBe(3)
    expect(frame.err).toContain(message)
    const plan = await wl('plan', 'start', 'remove-old-cards', '--from', name, 'Remove it')
    expect(plan.code).toBe(3)
    expect(plan.err).toContain(finish ? 'No framed problem or brief named' : message)
  })

  it.each([
    ['--in', 'some-initiative'],
    ['--after', 'some-change'],
    ['--lesson', 'some-lesson'],
  ])('refuses --from with %s as a usage error', async (flag, value) => {
    const { wl } = await briefed()
    const result = await wl(
      'plan',
      'start',
      'remove-old-cards',
      '--from',
      BRIEF_SLUG,
      flag,
      value,
      'x',
    )
    expect(result.code).toBe(2)
    expect(result.err).toContain('A plan starts from one origin')
  })
})

describe('the link both ways', () => {
  it('shows what started from a brief, and where a frame or plan came from', async () => {
    const { wl } = await briefed()
    await wl('frame', 'start', 'old-cards-linger', '--from', BRIEF_SLUG, 'Old cards linger')
    await wl('plan', 'start', 'remove-old-cards', '--from', BRIEF_SLUG, 'Remove the old card')
    const status = (await wl('status')).out
    expect(status).toMatch(
      new RegExp(
        `${BRIEF_SLUG}\\s+answered\\s+1 finding, 1 unknown.*; framed as old-cards-linger; planned as remove-old-cards`,
      ),
    )
    expect(status).toMatch(
      /old-cards-linger\s+framing\s+problem being framed \(from card-component-usage\)/,
    )
    expect(status).toMatch(
      /remove-old-cards\s+planning\s+spec in progress \(from card-component-usage\)/,
    )
  })

  it('leaves nothing pending after a brief, and starts from it long afterwards', async () => {
    const { wl, runs, store } = await briefed()
    expect(nextAction(runs(), () => false).action.kind).toBe('idea')
    // As a version that did not count the findings recorded it, a year ago.
    const id = runs().find(({ slug }) => slug === BRIEF_SLUG)?.id ?? ''
    const file = join(store, 'runs', id, 'events.jsonl')
    writeFileSync(
      file,
      readFileSync(file, 'utf8')
        .replace(/"at":"\d{4}/g, '"at":"2025')
        .replace(/,"found":\{[^}]*\}/, ''),
    )
    expect((await wl('status')).out).toMatch(/answered\s+brief ready/)
    await wl('frame', 'start', 'old-cards-linger', '--from', BRIEF_SLUG, 'Old cards linger')
    expect(nextAction(runs(), () => false).action).toMatchObject({ slug: 'old-cards-linger' })
  })

  it('still drops a brief that was not worth keeping', async () => {
    const { wl, runs } = await briefed()
    const dropped = await wl('drop', BRIEF_SLUG, 'Answered; nothing to change')
    expect(dropped.code, dropped.err).toBe(0)
    expect(nextAction(runs(), () => false).action.kind).toBe('idea')
    expect((await wl('status')).out).toMatch(/dropped\s+Answered; nothing to change/)
  })

  it('names the frame and plan commands when the brief is finished', async () => {
    const { wl } = await briefed(false)
    const finished = await wl('discover', 'finish', BRIEF_SLUG)
    expect(finished.out).toContain(`--from ${BRIEF_SLUG} <problem>`)
    expect(finished.out).toContain(`--from ${BRIEF_SLUG} <idea>`)
    expect(finished.out).toContain('1 finding, 1 unknown')
    expect(finished.out).not.toContain('wl drop')
  })

  // The person still chooses what follows a brief; only after that does chain carry on (#292).
  it.each([
    ['on', true],
    ['off', false],
  ])('with chain %s, says whether to go on once the person chooses', async (chain, said) => {
    const { wl } = await briefed(false)
    expect((await wl('config', 'set', 'chain', chain)).code).toBe(0)
    const finished = await wl('discover', 'finish', BRIEF_SLUG)
    expect(finished.out.includes('Once they choose, go on with that step in this turn.')).toBe(said)
  })
})
