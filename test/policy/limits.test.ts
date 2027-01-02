// Which limits of a policy are a wall, with each client and each way of working (#791).
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { heldLine, tokensHeld } from '../../src/policy/limits.js'
import { registerRepo } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { fixture } from '../run/headless-fixture.js'

const POLICY = { until: 'draft' as const }
const ANSWERS = { word: 'looked at between answers' }

async function chosen(...settings: [string, string][]) {
  const f = await fixture()
  const env = f.environment()
  // In the file of the project, which wins over what the person says for all of theirs.
  for (const [key, value] of settings)
    expect(await run(['config', 'set', key, value], memoryIo(f.root, env))).toBe(0)
  return { f, held: tokensHeld({ root: f.root, store: f.store, env }, POLICY) }
}

it.each([
  ['claude', { word: 'passed by at most', run: 64_000, day: 64_000 }],
  ['codex', ANSWERS],
  ['opencode', ANSWERS],
])('says what holds the tokens of %s', async (client, held) => {
  expect((await chosen(['run-client', client], ['run-model', 'one'])).held).toEqual(held)
})

it('counts the readers and the tasks that work at once, and says the weaker word', async () => {
  const claude: [string, string][] = [
    ['run-client', 'claude'],
    ['run-model', 'one'],
    ['run-review', 'angles'],
    ['review-minimum', '8'],
    ['review-parallel', '3'],
    ['factory-parallel', '2'],
  ]
  expect((await chosen(...claude)).held).toEqual({
    word: 'passed by at most',
    run: 192_000,
    day: 384_000,
  })
  const mixed = await chosen(...claude, ['review-client', 'codex'])
  expect(mixed.held).toEqual(ANSWERS)
})

it('uses the same words in the grant, the policy, the cost and the page', async () => {
  const { f, held } = await chosen()
  const line = heldLine(held)
  const grant = ['policy', 'grant', '--without-walls', '--until', 'draft']
  expect(await f.text([...grant, '--preview'])).toContain(line)
  expect((await f.invoke(grant)).result.tokens).toEqual(held)
  expect(await f.text(['policy', 'show'])).toContain(line)
  expect((await f.invoke(['policy', 'show'])).result.tokens).toEqual(held)
  expect(await f.text(['cost'])).toContain(line)
  expect((await f.invoke(['cost'])).result.tokens).toEqual(held)
  // The page lists the projects where something was done.
  registerRepo(f.store, f.root, null)
  const view = await f.invoke(['view', '--json'])
  expect(JSON.stringify(view.result)).toContain(`"held":"${held.word}"`)
})

it('says before the yes that most of the work would stop', async () => {
  const { f } = await chosen(['qa', 'on'], ['review-minimum', '8'])
  const grant = (...more: string[]) =>
    f.text(['policy', 'grant', '--without-walls', '--until', 'draft', '--preview', ...more])
  expect(await grant('--preset', 'overnight')).toContain(
    '8 of 9 small changes that were measured used more than 16.0k output tokens',
  )
  expect(await grant('--tokens', '90000,200000')).not.toContain('will probably stop')
  // Another flow was not measured, so nothing is said of it.
  await f.invoke(['config', 'set', 'qa', 'off'])
  expect(await grant('--preset', 'overnight')).not.toContain('will probably stop')
})
