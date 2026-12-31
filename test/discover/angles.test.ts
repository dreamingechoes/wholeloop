// A research where each source has its own reader (#526), over real processes and a real store.
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import type { RunEvent } from '../../src/state/events.js'
import { readRun } from '../../src/state/store.js'
import { refusedElsewhere } from '../helpers/elsewhere.js'
import { memoryIo } from '../helpers/io.js'
import {
  angle,
  angleOf,
  ask,
  asked,
  brief,
  CODE,
  type Fixture,
  finish,
  logged,
  QUESTION,
  read,
  readers,
  researchOf,
  SESSION,
  SLUG,
  standing,
  turnsOf,
  twoAngles,
  USAGE,
} from './angles-fixture.js'

/** Why a command was refused, with what to do next. */
const said = ({ result }: { result: { message?: string; next?: string } }) =>
  `${result.message} ${result.next}`
const TWO = { code: CODE, numbers: USAGE }
const eventsOf = (f: Fixture): RunEvent[] => {
  const [id] = readdirSync(join(f.store, 'runs')).filter((name) => name.startsWith(SLUG))
  return readRun(f.store, id ?? '')
}
const tell = (f: Fixture, ...args: string[]) => f.invoke(['discover', ...args], SESSION)
async function printed(f: Fixture, ...args: string[]) {
  const io = memoryIo(f.root, f.environment(SESSION))
  await run(args, io)
  return [...io.stderr, ...io.stdout].join('\n')
}

it('retries only the blocked research question and records the reader who asked its source', async () => {
  const f = await twoAngles()
  const bin = dirname(f.log)
  copyFileSync(join(bin, 'opencode'), join(bin, 'claude'))
  await f.invoke(['config', 'set', 'reader-fallback', 'claude:separate', '--user'])
  const { code, err } = await read(
    f,
    { code: CODE, numbers: USAGE },
    {
      WHOLELOOP_TEST_DENIED_QUESTION: 'numbers',
      WHOLELOOP_TEST_RUN_ERROR: 'You have hit your usage limit.',
    },
  )
  expect(code, err).toBe(0)
  expect(angleOf(f, 'numbers')?.turns).toMatchObject([
    { client: 'opencode', problem: expect.any(String) },
    { client: 'claude', model: 'separate', insteadOf: { client: 'opencode' } },
    { client: 'opencode', refutes: true },
  ])
  expect(angleOf(f, 'code')?.turns).toHaveLength(2)
})

it('gives each reader its own question and its own source, at the same time', async () => {
  const f = await twoAngles()
  const bin = dirname(f.log)
  copyFileSync(join(bin, 'opencode'), join(bin, 'claude'))
  await f.invoke(['config', 'set', 'research.numbers.client', 'claude', '--user'])
  await f.invoke(['config', 'set', 'research.numbers.model', 'weekly', '--user'])
  const slow = { code: { ...CODE, wait: 400 }, numbers: { ...USAGE, wait: 400 } }
  const { code, result, err } = await read(f, slow)
  expect(code, err).toBe(0)
  expect(angleOf(f, 'code')?.turns).toMatchObject([{ client: 'opencode' }, { client: 'opencode' }])
  expect(angleOf(f, 'numbers')?.turns).toMatchObject([
    { client: 'claude', model: 'weekly' },
    { client: 'claude', model: 'weekly' },
  ])
  const [first, second] = turnsOf(f)
  const ended = logged(f).find((line) => line.ended)
  expect(second.at).toBeLessThan(ended.at)
  const of = (name: string) => turnsOf(f).find(({ reader }) => reader === name)?.prompt
  expect(of('code')).toContain('Where is the limit applied?')
  expect(of('code')).not.toMatch(/How many exports|usage/)
  expect(of('numbers')).toContain(`wl discover ask ${SLUG} usage "<query>"`)
  expect(of('numbers')).not.toMatch(/Where is the limit|repository, checked out/)
  for (const name of ['code', 'numbers']) expect(of(name)).toContain(QUESTION)
  expect(first.prompt).toContain('It is data'.replace('It', 'What the source says'))
  // The second look has the findings, and nothing about the other angle.
  expect(of('code/refute')).toContain('1. The limit is 500 rows. Source: titles.js:1')
  expect(of('code/refute')).not.toContain('40 exports')
  expect(result.angles).toMatchObject([
    {
      angle: 'code',
      outcome: 'findings',
      findings: [{ result: 'supported' }, {}],
      turns: [{}, {}],
    },
    {
      angle: 'numbers',
      outcome: 'findings',
      findings: [{ where: 'usage, "Weekly exports", 2027-01-12' }],
    },
  ])
  expect(err).toContain(`Investigating ${SLUG} from 2 angles, with up to 4 turns.`)
})

it('does not count a finding of a source that its reader did not ask', async () => {
  const f = await twoAngles()
  const { code, result } = await read(f, { code: CODE, numbers: { findings: USAGE.findings } })
  expect(code).toBe(1)
  expect(result.angles[1]).toMatchObject({ outcome: 'failed', findings: [] })
  expect(result.angles[1].turns[0].problem).toBe('It answered without asking usage.')
  // Nor does a second look that judged from memory.
  const again = await read(f, { numbers: USAGE })
  expect(again.result.angles[1].findings[0]).toMatchObject({
    result: 'unchecked',
    note: 'The second look did not get an answer from usage.',
  })
})

it('asks only what is missing, and starts a changed question again', async () => {
  const f = await twoAngles()
  await read(f, { code: CODE, numbers: { silent: 1 } })
  expect(
    turnsOf(f)
      .map(({ reader }) => reader)
      .sort(),
  ).toEqual(['code', 'code/refute', 'numbers'])
  const { result } = await read(f, TWO)
  expect(
    turnsOf(f)
      .slice(3)
      .map(({ reader }) => reader),
  ).toEqual(['numbers', 'numbers/refute'])
  expect(turnsOf(f)[3].prompt).toContain('An earlier reader ended without recording its answer.')
  expect(result.angles[1].outcome).toBe('findings')
  await read(f, TWO)
  expect(turnsOf(f)).toHaveLength(5)
  await angle(f, 'code', 'repository', 'Who can change the limit?')
  expect(angleOf(f, 'code')).toMatchObject({ findings: [], turns: [{}, {}] })
  await read(f, TWO)
  expect(turnsOf(f)[5].prompt).toContain('Who can change the limit?')
})

it('tells a failure, a limit of time and an empty source apart, and puts each in Unknowns', async () => {
  const f = await asked()
  await angle(f, 'code', 'repository', 'Where is the limit applied?')
  await angle(f, 'failed', 'repository', 'Who chose the limit?')
  await angle(f, 'late', 'repository', 'When did it change?')
  await angle(f, 'empty', 'repository', 'Which customers asked?')
  await angle(f, 'people', 'support', 'What do customers say?')
  const { result, err } = await read(
    f,
    {
      code: CODE,
      failed: { silent: 1 },
      late: { hangs: 1 },
      empty: { missing: 'No file names a customer.' },
    },
    { WHOLELOOP_RESEARCH_MS: '2500' },
  )
  expect(err).toContain('Your session asks support, for people: a person.')
  expect(result.angles.map(({ outcome }: { outcome: string }) => outcome)).toEqual([
    ...['findings', 'failed', 'failed', 'nothing', 'waiting'],
  ])
  expect(result.next).toContain('again to ask only failed, late')
  expect(result.next).toContain('Ask support for people yourself.')
  const done = await finish(f, brief(['The limit is 500 rows. Source: titles.js:1']))
  expect(done.code, done.err).toBe(0)
  const unknowns = done.brief.slice(done.brief.indexOf('## Unknowns'))
  expect(unknowns).not.toContain('None known.')
  expect(unknowns).toContain(
    '- Who chose the limit? (failed, from repository): no answer. It ended without recording its answer.',
  )
  expect(unknowns).toContain(
    '- When did it change? (late, from repository): no answer. It reached its limit of',
  )
  expect(unknowns).toContain(
    '- Which customers asked? (empty, from repository): the source was read and does not say it. No file names a customer.',
  )
  expect(unknowns).toContain(
    '- What do customers say? (people, from support): nobody asked the person.',
  )
  // Finishing it again adds nothing twice.
  expect((await finish(f, done.brief)).brief).toBe(done.brief)
})

it('marks a finding that did not hold, wherever the brief goes', async () => {
  const f = await twoAngles()
  const { result } = await read(f, {
    ...TWO,
    'code/refute': { results: { 1: ['unsupported', 'titles.js:1 says 50 rows.'] } },
    'numbers/refute': { calls: [ask('again')] },
  })
  expect(result.angles[0].findings[0].result).toBe('unsupported')
  const done = await finish(
    f,
    brief([
      'Exports stop at 500 rows.\n  Source: titles.js:1',
      '40 exports a week reach it. Source: usage, "Weekly exports", 2027-01-12.',
      'Marta sees few complaints. Source: support, on the phone, 2027-01-13',
    ]),
  )
  expect(done.code, done.err).toBe(0)
  expect(done.brief).toContain(
    '- Exports stop at 500 rows.\n  (Did not hold: titles.js:1 says 50 rows.) Source: titles.js:1',
  )
  expect(done.result.results.findings.map(({ result }: { result: string }) => result)).toEqual([
    ...['unsupported', 'supported', 'unchecked'],
  ])
  expect(done.result.next).toContain('what is unsupported first')
  const framed = await printed(f, 'frame', 'start', 'raise-limit', '--from', SLUG, 'Exports stop')
  expect(framed).toContain(
    '(Did not hold: titles.js:1 says 50 rows.) Source: titles.js:1 [unsupported]',
  )
  expect((await finish(f, done.brief)).brief).toBe(done.brief)
})

it('refuses a finding that no reader returned and the session did not get itself', async () => {
  const f = await twoAngles()
  await read(f, TWO)
  const invented = brief([
    'Half of the exports reach it. Source: usage, "Yearly exports", 2026-12-31',
  ])
  const known = await finish(f, invented)
  expect(known.code).toBe(3)
  expect(said(known)).toContain(
    'No reader returned this finding from usage, and this session never asked it.',
  )
  await tell(f, 'ask', SLUG, 'usage', 'exports of a year')
  expect((await finish(f, invented)).code).toBe(0)
})

it('starts no other turn once the budget is spent', async () => {
  const f = await asked()
  await f.invoke(['config', 'set', 'research-budget', '8'])
  rmSync(join(f.root, '.wholeloop', 'work', SLUG), { recursive: true })
  await f.invoke(['drop', SLUG, 'Asked again with a budget.'], SESSION)
  await f.invoke(['discover', 'start', 'small-budget', 'Is the limit right?'], SESSION)
  const propose = (name: string) =>
    f.invoke(
      ['discover', 'angle', 'small-budget', name, '--source', 'repository', `Q ${name}`],
      SESSION,
    )
  for (const name of ['one', 'two', 'three']) await propose(name)
  await f.invoke(['config', 'set', 'research-parallel', '1', '--user'])
  const { code, result } = await f.invoke(['discover', 'run', 'small-budget'], {
    ...{ ...SESSION, ...readers({ one: CODE, two: CODE, three: CODE }) },
  })
  // Each turn of this client has 4 output tokens.
  expect(turnsOf(f).map(({ reader }) => reader)).toEqual(['one', 'one/refute'])
  expect(result.angles.map(({ outcome }: { outcome: string }) => outcome)).toEqual([
    ...['findings', 'waiting', 'waiting'],
  ])
  expect(code).toBe(1)
  expect(result.next).not.toContain('again to ask')
})

it('holds the brief back until each required source answers, or the person does without it', async () => {
  const f = await twoAngles()
  await f.invoke(['config', 'set', 'research-required', 'usage'])
  await read(f, { code: CODE, numbers: { silent: 9 } })
  const text = brief(['The limit is 500 rows. Source: titles.js:1'])
  const held = await finish(f, text)
  expect(held.code).toBe(3)
  expect(said(held)).toContain(
    'The brief needs an answer from usage, which is a required source here',
  )
  const without = ['--without', 'usage', '--note', 'The numbers come next week.']
  // The session cannot decide it, and neither can a turn that wl started.
  expect(said(await finish(f, text, without))).toContain('needs the person’s recorded answer')
  const alone = f.environment()
  const io = memoryIo(f.root, alone)
  await refusedElsewhere('discover/finish 1', ['discover', 'finish', SLUG, ...without], io)
  expect(await run(['discover', 'finish', SLUG, ...without], io)).toBe(0)
  const { brief: done } = await finish(
    f,
    readFileSync(join(f.root, '.wholeloop', 'work', SLUG, 'brief.md'), 'utf8'),
  )
  expect(done).toMatch(
    /^# Is the limit.*\n\n> Finished without usage: The numbers come next week\.\n\n## Question/m,
  )
  expect(done.match(/Finished without/g)).toHaveLength(1)
  expect(researchOf(f)?.without).toEqual([{ source: 'usage', note: 'The numbers come next week.' }])
})

it('takes up the standing questions, and asks whether the others apply', async () => {
  const f = await asked()
  await f.invoke(['config', 'set', 'research-angles', 'on', '--user'])
  standing(
    f,
    'privacy',
    '---\nname: privacy\nabout: Personal data\nsource: repository\n---\nWhich personal data does it use?\n',
  )
  standing(
    f,
    'prices',
    '---\nname: prices\nabout: What it costs\nsource: usage\nwhen: when it changes what a customer pays\n---\nWhat does it cost?\n',
  )
  const listed = await tell(f, 'angle', SLUG)
  expect(listed.result.undecided).toMatchObject([
    { angle: 'prices', when: 'when it changes what a customer pays' },
  ])
  const refused = await read(f, {})
  expect(refused.code).toBe(3)
  expect(said(refused)).toContain('- prices: when it changes what a customer pays')
  expect(said(await tell(f, 'angle', SLUG, 'privacy', 'Another question?'))).toContain(
    'already has its question',
  )
  expect((await tell(f, 'angle', SLUG, 'prices', '--skip', 'Nobody pays for it.')).code).toBe(0)
  const { result } = await read(f, { privacy: { missing: 'None.' } })
  expect(result.angles).toMatchObject([
    {
      angle: 'privacy',
      question: 'Which personal data does it use?',
      file: '.wholeloop/angles/research/privacy.md',
    },
  ])
  standing(f, 'broken', '---\nname: broken\nabout: x\n---\nWhat?\n')
  expect(said(await tell(f, 'angle', SLUG))).toContain('it has no source, the place that it asks')
})

it.each([
  [['angle', SLUG, 'Code', '--source', 'repository', 'Where?'], 2, 'lowercase words'],
  [['angle', SLUG, 'code'], 2, 'Give the angle its source'],
  [['angle', SLUG, 'code', '--source', 'usge', 'Where?'], 3, 'Did you mean usage'],
  [['run', SLUG], 3, 'has no angles to ask'],
  [['run', SLUG, 'other'], 2, 'Name one question'],
  [['finding', SLUG, '--at', 'titles.js:1', '--note', 'x'], 3, 'Only a reader that wl started'],
  [['read', SLUG], 3, 'Only a reader that wl started'],
])('refuses %j', async (args, code, message) => {
  const f = await asked()
  const done = await tell(f, ...args)
  expect({ code: done.code, said: said(done) }).toEqual({
    code,
    said: expect.stringContaining(message),
  })
})

it('has room for six angles', async () => {
  const f = await asked()
  for (const name of ['a', 'b', 'c', 'd', 'e', 'f'])
    await angle(f, name, 'repository', `Q ${name}?`)
  const seventh = await angle(f, 'g', 'web', 'One more?')
  expect(seventh.code).toBe(3)
  expect(said(seventh)).toContain('at most 6 angles')
  await tell(f, 'angle', SLUG, 'a', '--skip', 'It says the same as b.')
  expect((await angle(f, 'g', 'web', 'One more?')).code).toBe(0)
})

it('keeps a reader to its own source and its own commands', async () => {
  const f = await twoAngles()
  await read(f, {
    code: {
      ...CODE,
      calls: [
        ['discover', 'ask', '<slug>', 'usage', 'x'],
        ['discover', 'finding', '<slug>', '--at', 'missing.js:1', '--note', 'x'],
        ['discover', 'finding', '<slug>', '--at', 'the code', '--note', 'x'],
        ['discover', 'finish', '<slug>'],
        ['discover', 'result', '<slug>', '1', 'supported'],
        ['status'],
      ],
    },
    numbers: USAGE,
    'code/refute': {
      calls: [
        ['discover', 'finding', '<slug>', '--at', 'titles.js:1', '--note', 'x'],
        ['discover', 'result', '<slug>', '7', 'supported'],
      ],
    },
  })
  const said = logged(f).flatMap(({ called, status, said }) => (called ? [[status, said]] : []))
  const of = (text: string) => said.filter(([, words]) => String(words).includes(text)).length
  expect(of('Your source is repository, and not usage.'), JSON.stringify(said)).toBe(1)
  expect(of('is not a file of the repository')).toBe(1)
  expect(of('Name a file and its lines')).toBe(1)
  expect(of('A reader of a research can only ask its source')).toBe(4)
  expect(of('Name one of these findings: 1, 2.')).toBe(1)
  expect(angleOf(f, 'code')?.findings).toHaveLength(2)
})

it('says who is missing before the first turn', async () => {
  const f = await twoAngles()
  await f.invoke(['config', 'set', 'research.numbers.client', 'codex', '--user'])
  // Without the clients of the person who runs the tests.
  const PATH = [dirname(f.log), f.gh.bin, dirname(process.execPath), '/usr/bin', '/bin'].join(':')
  const refused = await read(f, TWO, { PATH })
  expect(refused.code).toBe(3)
  expect(said(refused)).toContain('The numbers angle of the research needs codex')
  expect(said(refused)).toContain('wl config set research.numbers.client <id>')
  expect(existsSync(f.log)).toBe(false)
})

it('leaves a tool that a turn cannot reach to the session, and says so before it starts', async () => {
  const f = await asked()
  await f.invoke([
    'config',
    'bind',
    'research.decisions',
    'tool',
    'documents.search',
    '--about',
    'Decisions',
  ])
  await f.invoke(['drop', SLUG, 'Another source is needed.'], SESSION)
  await f.invoke(['discover', 'start', 'why-limit', 'Why is there a limit?'], SESSION)
  const propose = (name: string, source: string) =>
    f.invoke(['discover', 'angle', 'why-limit', name, '--source', source, 'Why?'], SESSION)
  await propose('code', 'repository')
  await propose('reasons', 'decisions')
  const settings = join(dirname(f.log), 'servers.json')
  writeFileSync(settings, '{"mcp":{"documents":{"type":"local","command":["documents"]}}}')
  const start = (servers: Record<string, string>) =>
    f.invoke(['discover', 'run', 'why-limit'], {
      ...{
        ...SESSION,
        ...readers({ code: CODE, reasons: DECISIONS, 'reasons/refute': { uses: DECISIONS.uses } }),
      },
      WHOLELOOP_TEST_TOOL_CLIENT: join(import.meta.dirname, '../fixtures/tool/client.mjs'),
      WHOLELOOP_TEST_TOOL_LOG: f.log,
      OPENCODE_CONFIG: settings,
      WHOLELOOP_TEST_SERVERS: JSON.stringify(servers),
    })
  const alone = await start({ documents: 'signin' })
  expect(alone.err).toMatch(
    /Your session asks decisions, for reasons: documents asks somebody to sign in/,
  )
  expect(alone.result.angles[1]).toMatchObject({ outcome: 'waiting', session: expect.any(String) })
  expect(turnsOf(f).map(({ reader }) => reader)).toEqual(['code', 'code/refute'])
  const { result, err } = await start({ documents: 'ready' })
  expect(err).not.toContain('Your session asks')
  expect(result.angles[1].findings).toMatchObject([
    { where: 'decisions, "Export limits", 2027-01-12', result: 'supported' },
  ])
  const turn = logged(f)
    .filter(({ step }) => step === 'research')
    .at(-1)
  expect(turn.config).toContain('"action":"documents_search","resource":"*","effect":"allow"')
})
const DECISIONS = {
  uses: [{ tool: 'documents.search' }],
  findings: [{ at: '"Export limits", 2027-01-12', note: 'It was a limit of memory.' }],
}

it('goes on after an interruption, without the client that was left at work', async () => {
  const f = await twoAngles()
  await read(f, { code: CODE, numbers: { silent: 1 } })
  // As a command leaves it when nothing can end it in time.
  const [id] = readdirSync(join(f.store, 'runs')).filter((name) => name.startsWith(SLUG))
  const file = join(f.store, 'runs', id ?? '', 'events.jsonl')
  const { angle: _, ...last } = eventsOf(f).at(-1) as RunEvent & { angle: string }
  const { schema, at, run: own, repo } = last
  const reading = {
    type: 'discover.angle-reading',
    angle: 'numbers',
    client: 'opencode',
    model: null,
    pid: 99_999_999,
  }
  writeFileSync(
    file,
    `${readFileSync(file, 'utf8')}${JSON.stringify({ schema, at, run: own, repo, ...reading })}\n`,
  )
  expect(angleOf(f, 'numbers')?.working?.pid).toBe(99_999_999)
  const { result } = await read(f, TWO)
  expect(result.angles[1].turns).toMatchObject([
    { problem: 'It ended without recording its answer.' },
    { problem: 'The research was interrupted.', tokens: null },
    {},
    { refutes: true },
  ])
  expect(result.angles[1].working).toBeUndefined()
})

it('says that the checkout changed under a reader', async () => {
  const f = await twoAngles()
  const { result } = await read(f, { code: { ...CODE, edits: true }, numbers: USAGE })
  expect(result.changedCheckout).toBe(true)
})

it('shows what each angle cost, and keeps it out of the steps of the session', async () => {
  const f = await twoAngles()
  await read(f, TWO)
  const cost = await f.invoke(['cost', SLUG], SESSION)
  expect(cost.result.angles).toMatchObject([
    { angle: 'code', source: 'repository', turns: 2, tokens: 8 },
    { angle: 'numbers', source: 'usage', turns: 2, tokens: 8 },
  ])
  expect(cost.result.models).toMatchObject([
    { client: 'opencode', reader: true, turns: 4, tokens: 16 },
  ])
  const text = await printed(f, 'cost', SLUG)
  expect(text).toContain('  numbers, from usage: 8 output tokens and')
  expect(text).toContain('(readers of a research) 16 output tokens in 4 turns')
  const log = await printed(f, 'log', SLUG)
  expect(log).toContain('Angle code, from repository: Where is the limit applied?')
  expect(log).toContain('numbers asked usage')
})

it('changes nothing for somebody who did not ask for it', async () => {
  const f = await asked()
  const before = eventsOf(f).map(({ type }) => type)
  expect(before).toEqual(['discover.started', 'guide.given'])
  const { result } = await finish(f, brief(['It is trimmed. Source: titles.js:1']))
  expect(eventsOf(f).map(({ type }) => type)).toEqual([...before, 'discover.finished'])
  expect(result).not.toHaveProperty('results')
  expect(result).not.toHaveProperty('without')
})
