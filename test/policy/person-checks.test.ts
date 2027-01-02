// A policy cannot settle what only the person can see, so it does not approve a check of that kind
// that neither the item nor their answer asked for.
import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { parseSpec } from '../../src/plan/spec.js'
import { unaskedChecks } from '../../src/plan/tracker-criteria.js'
import type { RunEvent } from '../../src/state/events.js'
import { appendEvent, newRunId } from '../../src/state/store.js'
import { openWorkFolder, specPath } from '../../src/workspace/paths.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const slug = 'search-titles'
const LOOKS = 'The box looks right — checked by the person'
const item = (criteria: string) => ({
  id: '12',
  title: 'Search titles',
  body: `## Acceptance criteria\n${criteria}`,
  url: 'https://tracker.invalid/12',
})
const FOUND = '- [ ] A search finds a title'
const spec = (extra: string) =>
  `# Search titles\n\n## Goal\nFind them.\n\n## Context\nThe list is long.\n\n## Acceptance criteria\n${FOUND} — checked by test "titles"\n${extra}\n\n## Checks\nnode titles.test.js\n\n## Open questions\n`
const events = (...list: object[]) => list as unknown as RunEvent[]
const shown = { type: 'plan.checked', personChecks: [LOOKS] }
const asked = { type: 'headless.stopped', stop: { reason: 'person', step: 'plan' } }
const replied = { type: 'headless.replied' }

it.each([
  ['the plan added it', FOUND, [], [LOOKS]],
  ['the item asks for it', `${FOUND}\n- [ ] ${LOOKS}`, [], []],
  // The item has the criterion and does not say that a person has to look.
  ['the item leaves how open', `${FOUND}\n- [ ] The box looks right`, [], [LOOKS]],
  ['the person answered the plan that had it', FOUND, [shown, asked, replied], []],
  ['the answer came before it', FOUND, [asked, replied, shown], [LOOKS]],
  ['the plan asked and nobody answered', FOUND, [shown, asked], [LOOKS]],
])('knows who asked for a check by the person when %s', (_, criteria, before, expected) => {
  const parsed = parseSpec(spec(`- [ ] ${LOOKS}`))
  expect(unaskedChecks(item(criteria), parsed, events(...before))).toEqual(expected)
})

it('names the check in wl plan check and in the refusal, and lets the person approve it', async () => {
  const repo = tempRepo({
    'package.json': '{"scripts":{"test":"node titles.test.js"}}',
    'titles.test.js': '',
  })
  const store = tempDir()
  const tracker = item(FOUND)
  appendEvent(store, newRunId(slug), repo, { type: 'plan.started', slug, workType: 'fix', tracker })
  openWorkFolder(repo, slug)
  writeFileSync(specPath(repo, slug), spec(`- [ ] ${LOOKS}`))
  const wl = async (...args: string[]) => {
    const io = memoryIo(repo, { WHOLELOOP_HOME: store })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  await wl('policy', 'grant', '--without-walls', '--points', 'spec')
  expect((await wl('plan', 'check', slug)).out).toContain(
    `A policy cannot approve them:\n- [ ] ${LOOKS}\nProve it with a test, a command or the running app`,
  )
  expect(JSON.parse((await wl('plan', 'check', slug, '--json')).out).personChecks).toEqual([LOOKS])
  const refused = await wl('plan', 'approve', slug, '--by', 'policy')
  expect(refused).toMatchObject({
    code: 3,
    err: expect.stringContaining(`nobody asked for: “${LOOKS}”`),
  })
  expect((await wl('plan', 'approve', slug)).code).toBe(0)
})
