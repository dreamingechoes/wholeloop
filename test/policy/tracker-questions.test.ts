// What an item leaves undecided waits for the person, also when the model would rather go on.
import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { configureFactory, OPEN_QUESTION } from '../../measure/smoke/factory.js'
import { run } from '../../src/cli/run.js'
import { trackerQuestions } from '../../src/plan/tracker-questions.js'
import { appendEvent, newRunId } from '../../src/state/store.js'
import { openWorkFolder, specPath } from '../../src/workspace/paths.js'
import { watchFixture } from '../factory/watch-fixture.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const slug = 'default-empty-titles'
const criteria = '## Acceptance criteria\n- [ ] An empty title has a text'
const item = (questions?: string) => ({
  id: '12',
  title: 'Empty titles',
  body: `${questions === undefined ? '' : `## Open questions\n${questions}\n\n`}${criteria}`,
  url: 'https://tracker.invalid/12',
})
const spec = `# Empty titles\n\n## Goal\nName them.\n\n## Context\nThey print nothing.\n\n${criteria} — checked by test "titles"\n\n## Checks\nnode titles.test.js\n\n## Open questions\n`

it.each([
  ['- Which text?\n- For every list?', ['Which text?', 'For every list?']],
  ['1. Which text,\n   and why?\n2) [ ] When?', ['Which text, and why?', 'When?']],
  ['- [ ] Which text?', ['Which text?']],
  ['Which text\nreplaces it?\n\nWhen?', ['Which text replaces it?', 'When?']],
  ['### Titles\nWhich text?', ['Which text?']],
  ['', []],
  ['None', []],
  ['- None.', []],
  ['N/A', []],
  ['_No response_', []],
  ['<!-- What is\nnot decided? -->', []],
  [undefined, []],
])('reads %j', (section, questions) => {
  expect(trackerQuestions(item(section))).toEqual(questions)
})

function planned(questions?: string) {
  const repo = tempRepo({
    'package.json': '{"scripts":{"test":"node titles.test.js"}}',
    'titles.test.js': '',
  })
  const store = tempDir()
  appendEvent(store, newRunId(slug), repo, {
    type: 'plan.started',
    slug,
    workType: 'fix',
    tracker: item(questions),
  })
  const file = specPath(repo, slug)
  openWorkFolder(repo, slug)
  writeFileSync(file, spec)
  return async (...args: string[]) => {
    const io = memoryIo(repo, { WHOLELOOP_HOME: store })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
}

it('names every question in the check and in the refusal, and lets the person approve', async () => {
  const wl = planned('- Which text?\n- For every list?')
  await wl('policy', 'grant', '--without-walls', '--points', 'spec')
  expect((await wl('plan', 'check', slug)).out).toContain(
    'until the person answers them:\n- Which text?\n- For every list?\nAsk the person and end the turn.',
  )
  expect(JSON.parse((await wl('plan', 'check', slug, '--json')).out).openQuestions).toEqual([
    'Which text?',
    'For every list?',
  ])
  const refused = await wl('plan', 'approve', slug, '--by', 'policy')
  expect(refused.code).toBe(3)
  expect(refused.err).toContain(
    'The tracker item still has open questions for the person: “Which text?”, “For every list?”.',
  )
  expect(refused.err).toContain('ask the person these questions and end the turn.')
  const approved = await wl('plan', 'approve', slug)
  expect(approved.code, approved.err).toBe(0)
  expect(JSON.parse((await wl('plan', 'check', slug, '--json')).out)).not.toHaveProperty(
    'openQuestions',
  )
})

it.each([['None'], [''], [undefined]])('approves an item whose section is %j', async (section) => {
  const wl = planned(section)
  await wl('policy', 'grant', '--without-walls', '--points', 'spec')
  expect((await wl('plan', 'check', slug)).out).not.toContain('open questions')
  expect(JSON.parse((await wl('plan', 'check', slug, '--json')).out)).not.toHaveProperty(
    'openQuestions',
  )
  const approved = await wl('plan', 'approve', slug, '--by', 'policy')
  expect(approved.code, approved.err).toBe(0)
})

const asked = expect.stringContaining(
  'The tracker item still has open questions for the person: “Which text replaces an empty title?',
)

async function hasty() {
  const f = watchFixture()
  await configureFactory(f, [OPEN_QUESTION])
  await f.scripted(
    'policy',
    'grant',
    '--without-walls',
    '--points',
    'spec',
    '--until',
    'planned',
    '--hours',
    '0.1,1',
  )
  f.env.WHOLELOOP_TEST_RUN_MODE = 'hasty'
  const first = await f.watch([f.stop])
  expect(first.report.items).toEqual([
    expect.objectContaining({
      id: '32',
      stop: expect.objectContaining({ reason: 'person', message: asked }),
    }),
  ])
  return { f, name: f.runFor('32').slug }
}

it.concurrent('waits in the factory for the answer to a model that did not ask', async () => {
  const { f, name } = await hasty()
  expect(await f.scripted('status')).toMatch(
    new RegExp(`^Waiting for your answer or decision\\n {2}${name} .+ Next: wl answer ${name}`),
  )
  await f.scripted('answer', name, 'Use Untitled.')
  const { report } = await f.watch([f.stop])
  expect(report.items).toEqual([expect.objectContaining({ id: '32', endpoint: 'planned' })])
})

it.concurrent('waits for the answer in wl run', async () => {
  const { f, name } = await hasty()
  const { code, output } = await f.command(['run', name, '--reply', 'Use Untitled.', '--json'])
  expect(code, output).toBe(0)
  expect(JSON.parse(output)).toMatchObject({ endpoint: 'planned', stop: { reason: 'endpoint' } })
})
