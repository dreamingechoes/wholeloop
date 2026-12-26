// The person sees the new errors before each decision, and none of them decides anything (#503).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { refusedElsewhere } from '../helpers/elsewhere.js'
import { plan } from '../rollout/fixture.js'
import { call, decide, entry, fixture, OLD, SLUG, UNFLAGGED } from './fixture.js'

const known = (id: string, note = 'A crawler sends it.') => [
  ...['learn', SLUG, '--error', id, '--known', '--note', note],
]
const listed = (out: string) => [...out.matchAll(/^ {2}(E-\d+) /gm)].map(([, id]) => id)

it('lists the ten most frequent in order, and marks the files that the change touched', async () => {
  const f = await fixture()
  const many = Array.from({ length: 12 }, (_, index) => entry(`E-${index + 1}`, index + 1))
  const [first] = f.touchedFiles()
  f.answers(
    ...many,
    entry('E-20', 38, {
      title: 'TypeError: price is undefined',
      people: 12,
      location: `${first}:4`,
      url: 'https://errors.invalid/E-20',
    }),
    entry('E-21', 2, { firstSeen: OLD }),
    { name: 'no id' },
  )
  const { out } = await f.invoke(call)
  expect(listed(out)).toEqual(['E-20', ...Array.from({ length: 9 }, (_, i) => `E-${12 - i}`)])
  expect(out).toMatch(/^New errors since \d{4}-\d\d-\d\d \(observed\), with their text quoted/m)
  expect(out).toContain(
    `  E-20  "TypeError: price is undefined"  38 times, 12 people  ${first}:4 *`,
  )
  for (const line of [
    '* This change touched that file. It is a hint, and not the cause.',
    'And 3 more that happen less often.',
    'Seen before: 1 error, not shown.',
    '1 entry of the answer could not be read.',
    'Next: ask the person what each new error means, then decide the next step.',
  ])
    expect(out).toContain(line)
  expect(out).not.toContain('https://errors.invalid')
  expect((await f.invoke(['learn', SLUG, '--errors'])).out).toContain('https://errors.invalid/E-20')
  const json = JSON.parse((await f.invoke([...call, '--json'])).out)
  expect(json.errors).toMatchObject({ others: 3, before: 1, skipped: 1, known: [] })
  expect(json.errors.errors[0]).toMatchObject({ id: 'E-20', touched: true })
})

it('shows them in learn when the change has no rollout, from its merge', async () => {
  const f = await fixture({ spec: UNFLAGGED })
  f.answers(entry('E-1', 3), entry('E-2', 1, { firstSeen: '2026-12-01T09:59:00Z' }))
  const { out } = await f.invoke(['learn', SLUG])
  expect(out).toContain('New errors since 2026-12-01 (observed)')
  expect(listed(out)).toEqual(['E-1'])
  const json = JSON.parse((await f.invoke(['learn', SLUG, '--json'])).out)
  expect(json.errors.errors).toMatchObject([{ id: 'E-1' }])
})

it.each<[string, string, string]>([
  ['no errors', 'echo "[]"', 'No new errors since'],
  ['no answer', 'echo "trace: a@b.invalid"; exit 7', 'did not answer, so new errors since'],
  ['an answer that is no list', 'echo "<html>"', 'could not be read, so new errors since'],
])('says %s in its own words, and lets the person decide', async (name, command, text) => {
  const f = await fixture({ binding: 'none' })
  await f.bind('command', command)
  const { out } = await f.invoke(call)
  expect(out).toContain(text)
  if (name === 'no answer') expect(out).toContain('Its command exited with 7.')
  expect(out).not.toContain('a@b.invalid')
  expect(JSON.stringify(f.readings())).not.toContain('a@b.invalid')
  await f.says()
  const widened = await f.invoke(decide('widen', 'The numbers are good.'), f.session)
  expect(widened.code, widened.err).toBe(0)
})

it('asks the person to look when nothing reads the tracker, and prints nothing without one', async () => {
  const f = await fixture({ binding: 'none' })
  const before = await f.invoke(call)
  expect(before.out).not.toMatch(/new error|error tracker/i)
  await f.bind('none')
  expect((await f.invoke(call)).out).toBe(before.out)
  expect((await f.invoke(['learn', SLUG, '--errors'])).err).toContain('No error tracker is bound')
  await f.bind('person', 'the error page')
  const { out } = await f.invoke(call)
  expect(out).toMatch(/Ask the person to look for new errors since \S+ in the error page\./)
  expect((await f.invoke(decide('widen', 'I looked.'))).code).toBe(0)
  expect(f.readings()).toEqual([])
})

describe('between the answer and the command', () => {
  it('asks again for an error that appeared, and not for one that grew or went away', async () => {
    const f = await fixture()
    f.answers(entry('E-1', 3), entry('E-3', 1))
    await f.invoke(call, f.session)
    await f.says('Widen it.')
    f.answers(entry('E-1', 900), entry('E-2', 1, { title: 'Timeout' }))
    const refused = await f.invoke(decide('widen', 'E-1 is rare.'), f.session)
    expect(refused.code).toBe(3)
    await refusedElsewhere('product-errors/command 1', known('E-1'), {
      ...{ cwd: f.repo, env: f.env() },
    })
    expect(refused.err).toContain('The person has not seen this new error: E-2 "Timeout".')
    // Running it again is no answer.
    const again = await f.invoke(decide('widen', 'E-1 is rare.'), f.session)
    expect(again.err).toContain('The state changed: new errors, E-2.')
    await f.invoke(call, f.session)
    await f.says('Widen it anyway.')
    f.answers(entry('E-2', 40))
    const widened = await f.invoke(decide('widen', 'Both are rare.'), f.session)
    expect(widened.code, widened.err).toBe(0)
    expect(widened.out).not.toContain('E-2')
  })

  it('goes back to 0% without asking the tracker', async () => {
    const f = await fixture()
    await f.invoke(call, f.session)
    await f.says('Take it back.')
    f.answers(entry('E-1', 3))
    const readings = f.readings().length
    const back = await f.invoke(decide('rollback', 'It fails.'), f.session)
    expect(back.code, back.err).toBe(0)
    expect(f.readings()).toHaveLength(readings)
  })

  it('asks again in learn too', async () => {
    const f = await fixture({ spec: UNFLAGGED })
    const keep = ['learn', SLUG, '--decision', 'keep', '--note', 'Not checked: it works.']
    await f.invoke(['learn', SLUG], f.session)
    await f.says('Keep it.')
    f.answers(entry('E-1', 3))
    const refused = await f.invoke(keep, f.session)
    expect(refused.err).toContain('The person has not seen this new error: E-1')
    expect(f.state().phase).toBe('released')
    await f.invoke(['learn', SLUG], f.session)
    await f.says('Keep it.')
    const kept = await f.invoke(keep, f.session)
    expect(kept.code, kept.err).toBe(0)
    expect(f.state().phase).toBe('learned')
  })
})

it('leaves out an error that the person marked, also after another step', async () => {
  const f = await fixture()
  f.answers(entry('E-1', 3), entry('E-2', 1))
  expect((await f.invoke(known('E-1'), f.session)).err).toContain('No reading of the new errors')
  await f.invoke(call, f.session)
  expect((await f.invoke(known('E-1'), f.session)).err).toContain('has not answered')
  await f.says('E-1 is a crawler. Widen it.')
  const marked = await f.invoke(known('E-1'), f.session)
  expect(marked.out).toContain('E-1 is known and leaves the list: A crawler sends it.')
  // The mark and the decision come from the same answer.
  const widened = await f.invoke(decide('widen', 'Only a crawler.'), f.session)
  expect(widened.code, widened.err).toBe(0)
  writeFileSync(f.exposureFile, '100%\n')
  await f.done([...call, '--applied'])
  const { out } = await f.invoke(call)
  expect(listed(out)).toEqual(['E-2'])
  expect(out).toContain('Marked as known: 1 error, not shown.')
  expect((await f.invoke(['learn', SLUG, '--errors'])).out).toContain('E-1: A crawler sends it.')
  expect(f.state().knownErrors).toEqual([{ id: 'E-1', note: 'A crawler sends it.' }])
  expect(f.events().find(({ type }) => type === 'errors.known')).toMatchObject({ heard: 'yes' })
  expect((await f.invoke(['log', SLUG])).out).toContain('Marked error E-1 as known by the person')
})

it('shows them at a checkpoint and before it is due, and asks again there', async () => {
  const measured = (days: string) =>
    plan
      .replace('## Measurement plan\n', `## Measurement plan\nCheckpoints: ${days}\n\n`)
      .replace(/\n## Success[\s\S]*?(?=\n## Measurement)/, '')
  const early = await fixture({ spec: measured('D+7') })
  early.answers(entry('E-1', 3))
  await early.step(100)
  const waiting = await early.invoke(['learn', SLUG])
  expect(waiting.out).toContain('Checkpoint D+7')
  expect(listed(waiting.out)).toEqual(['E-1'])

  const f = await fixture({ spec: measured('D+0') })
  await f.step(100)
  expect((await f.invoke(['learn', SLUG, '--no-wait'], f.session)).out).toContain('No new errors')
  await f.says('Keep it.')
  f.answers(entry('E-1', 3))
  const keep = ['learn', SLUG, '--no-wait', '--decision', 'keep', '--note', 'It works.']
  expect((await f.invoke(keep, f.session)).err).toContain('has not seen this new error: E-1')
  await f.invoke(['learn', SLUG, '--no-wait'], f.session)
  await f.says('Keep it.')
  const kept = await f.invoke(keep, f.session)
  expect(kept.code, kept.err).toBe(0)
  expect(f.state().learned?.decision).toBe('keep')
})

it.each([
  ['a reason', ['--error', 'E-1', '--known']],
  ['the mark', ['--error', 'E-1', '--note', 'why']],
  ['the error', ['--known', '--note', 'why']],
  ['one thing at a time', ['--errors', '--decision', 'keep']],
])('needs %s', async (_name, args) => {
  const f = await fixture({ widened: false })
  expect((await f.invoke(['learn', SLUG, ...args])).code).toBe(2)
})

it('gives the command the period and the commit', async () => {
  const f = await fixture({ binding: 'none' })
  const seen = join(f.temp, 'seen')
  const names = ['ERRORS_FROM', 'ERRORS_TO', 'RELEASE_COMMIT'].map((name) => `$WHOLELOOP_${name}`)
  await f.bind('command', `echo "${names.join(' ')}" > '${seen}'; echo '[]'`)
  await f.invoke(call)
  const [from = '', to = '', commit] = f.readText(seen).trim().split(' ')
  expect(Date.parse(from)).toBeLessThan(Date.parse(to))
  expect(commit).toBe(f.state().merge?.commit)
})
