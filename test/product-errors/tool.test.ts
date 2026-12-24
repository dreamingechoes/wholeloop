// A tool of the client gives the same list as a command, from the client's own record of the call.
import { expect, it } from 'vitest'
import { call, decide, entry, fixture, OLD, SLUG } from './fixture.js'

const args = ['--args', '{"since":"{since}","commit":"{commit}"}', '--value', '$.issues']
const fields = ['--fields', '{"id":"shortId","firstSeen":"first_seen","location":"culprit"}']
const issue = (id: string, count: number, first_seen: string) => ({
  shortId: id,
  title: `Error ${id}`,
  count: String(count),
  first_seen,
  culprit: 'cart/total.js',
  user: { email: 'a@b.invalid' },
})
const NEW = entry('', 0).firstSeen

it('prints the exact call and reads the list from its result', async () => {
  const f = await fixture({ binding: 'none' })
  await f.bind('tool', 'tracker.search', ...args, ...fields)
  const asked = await f.invoke(call, f.session)
  expect(asked.code).toBe(3)
  const issues = [issue('E-1', 3, NEW), issue('E-2', 9, NEW), issue('E-3', 1, OLD)]
  const given = f.calls(asked.err, { issues })
  expect(given).toEqual({
    since: expect.stringMatching(/^\d{4}-.+Z$/),
    commit: f.state().merge?.commit,
  })
  const shown = await f.invoke([...call, '--json'], f.session)
  expect(shown.code, shown.err).toBe(0)
  const { errors } = JSON.parse(shown.out)
  expect(errors).toMatchObject({ channel: 'client-tool', evidence: 'observed', before: 1 })
  expect(JSON.stringify(f.readings())).not.toContain('a@b.invalid')

  await f.bind('command', `cat '${f.answer}'`)
  f.answers(
    entry('E-1', 3, { location: 'cart/total.js' }),
    entry('E-2', 9, { location: 'cart/total.js' }),
    entry('E-3', 1, { firstSeen: OLD }),
  )
  const command = JSON.parse((await f.invoke([...call, '--json'])).out).errors
  expect({ ...command, channel: 'client-tool' }).toEqual(errors)
})

it('reads again for a decision, after the answer of the person', async () => {
  const f = await fixture({ binding: 'none' })
  await f.bind('tool', 'tracker.search', ...args, ...fields)
  f.calls((await f.invoke(call, f.session)).err, { issues: [issue('E-1', 3, NEW)] })
  expect((await f.invoke(call, f.session)).code).toBe(0)
  // One of a moment ago is shown again without another call.
  expect((await f.invoke(call, f.session)).code).toBe(0)
  await f.says('Widen it.')
  const widen = decide('widen', 'E-1 is rare.')
  const asked = await f.invoke(widen, f.session)
  expect(asked.err).toContain('call tracker.search with')
  f.calls(asked.err, { issues: [issue('E-1', 3, NEW), issue('E-2', 1, NEW)] })
  expect((await f.invoke(widen, f.session)).err).toContain('has not seen this new error: E-2')
})

it.each<[string, (f: Awaited<ReturnType<typeof fixture>>, printed: string) => void, string]>([
  ['fails', (f, printed) => f.calls(printed, 'denied', true), 'tracker.search failed'],
  ['is not made', () => {}, 'No recorded call to tracker.search'],
])('goes on when the call %s', async (_name, act, text) => {
  const f = await fixture({ binding: 'none' })
  await f.invoke(call, f.session)
  await f.bind('tool', 'tracker.search', ...args, ...fields)
  await f.says('Widen it.')
  const widen = decide('widen', 'The numbers are good.')
  act(f, (await f.invoke(widen, f.session)).err)
  const widened = await f.invoke(widen, f.session)
  expect(widened.code, widened.err).toBe(0)
  expect(f.readings().at(-1)?.reading).toMatchObject({
    state: 'no answer',
    evidence: 'unavailable',
    detail: expect.stringContaining(text),
  })
})

it.each<[string, string[], RegExp]>([
  ['no arguments', ['tool', 'tracker.search'], /--args/],
  [
    'an unknown field',
    ['tool', 'tracker.search', ...args, '--fields', '{"trace":"x"}'],
    /--fields/,
  ],
  ['fields that are no object', ['tool', 'tracker.search', ...args, '--fields', 'id'], /--fields/],
  ['fields of a command', ['command', 'true', '--fields', '{"id":"x"}'], /--fields/],
  ['a repository skill', ['repository-skill', 'errors'], /Use a command, a tool or a person/],
])('refuses a binding with %s', async (_name, [channel = '', ...rest], reason) => {
  const f = await fixture({ widened: false, binding: 'none' })
  const { code, err } = await f.bind(channel, ...rest)
  expect(code).toBe(2)
  expect(err).toMatch(reason)
  expect((await f.invoke(['learn', SLUG, '--errors'])).err).toContain('No error tracker is bound')
})
