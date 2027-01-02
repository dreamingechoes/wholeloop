// The person reads the routines, and starts or dismisses what they propose.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { readRoutine, recordOf, routineNamed } from '../../src/maintenance/routines.js'
import { maintained, proposed } from './fixture.js'

const [one, two] = [proposed('titles-1.1.0'), proposed('spaces-2.0.1')]
const list = async (f: ReturnType<typeof maintained>) =>
  (await f.wl('maintain', '--json')).json().routines[0]

it('reads the routines, keeps their proposals and starts nothing', async () => {
  const f = maintained()
  expect((await f.wl('maintain')).out).toContain('No maintenance routine is bound.')
  expect((await f.wl('status')).out).not.toContain('Maintenance')
  expect((await f.bind()).code).toBe(0)
  expect((await f.wl('status')).out).toContain('Maintenance: a routine was never read.')

  f.prints([one, two])
  const read = await f.wl('maintain')
  expect(read.code, read.err).toBe(0)
  expect(read.out).toBe(
    [
      'dependencies: 2 open',
      '  titles-1.1.0  Update titles-1.1.0',
      '  spaces-2.0.1  Update spaces-2.0.1',
      '',
      'Next: wl maintain show dependencies titles-1.1.0, or start or dismiss it.',
    ].join('\n'),
  )
  expect((await f.wl('maintain', 'show', 'dependencies', one.id)).out).toContain(one.body.trim())
  expect(f.runs()).toEqual([])
  expect(f.changes()).toBe('')

  // Status takes both numbers from the records, so a broken command does not matter to it.
  f.prints('broken')
  expect((await f.wl('status')).out).toMatch(
    /Maintenance: 2 open proposals, read \d+s ago\. See wl maintain\./,
  )
  expect((await f.wl('status', '--json')).json().maintenance.open).toBe(2)

  // What the routine does not report any more leaves the list. The first sighting is kept.
  const found = recordOf(f.place, 'dependencies')?.items[1]?.foundAt
  f.prints([two])
  expect(await list(f)).toMatchObject({ open: [{ id: two.id, foundAt: found }] })
  f.prints('')
  expect((await list(f)).open).toEqual([])
})

it.each([
  ['fails', 'exit 3', /failed with exit code 3/],
  ['prints something else', 'echo done', /has to print a JSON list/],
  ['prints too much', `node -e 'console.log(" ".repeat(3e6) + "[]")'`, /printed too much/],
])('keeps the earlier proposals when a routine %s', async (_name, source, problem) => {
  const f = maintained()
  await f.bind()
  f.prints([one])
  await f.wl('maintain')
  await f.bind(source)
  const again = await f.wl('maintain', 'dependencies')
  expect(again.code).toBe(1)
  expect(again.out).toMatch(problem)
  expect(again.out).toContain('dependencies: 1 open, from an earlier reading')
  expect((await list(f)).open).toHaveLength(1)
  expect(f.runs()).toEqual([])
})

it('ends a routine that takes too long', async () => {
  const f = maintained()
  await f.bind('sleep 20')
  const problem = await readRoutine(
    f.place,
    routineNamed(f.place, 'dependencies'),
    f.env,
    Date.now(),
    100,
  )
  expect(problem).toBe('Its command did not finish in 0.1 seconds.')
})

it('starts a proposal once, and its plan has the evidence', async () => {
  const f = maintained()
  await f.bind()
  f.prints([one, { ...two, url: 'https://github.com/example/fixture/issues/8' }])
  await f.wl('maintain')
  const first = await f.wl('maintain', 'start', 'dependencies', one.id)
  expect(first.code, first.err).toBe(0)
  expect(first.out).toContain('Proposal: ')
  const [run] = f.runs()
  expect(run).toMatchObject({
    workType: 'fix',
    maintenance: { routine: 'dependencies', item: one.id },
    tracker: { id: `dependencies/${one.id}`, url: '' },
  })
  expect(run?.maintenance?.policy).toBeUndefined()
  const notes = join(f.repo, '.wholeloop', 'work', run?.slug ?? '', 'issue.md')
  expect(readFileSync(notes, 'utf8')).toBe(`# ${one.title}\n\n${one.body}\n`)

  const again = await f.wl('maintain', 'start', 'dependencies', one.id)
  expect(again.code).toBe(3)
  expect(again.err).toContain(`${one.id} was already started as ${run?.slug}.`)
  expect(await list(f)).toMatchObject({
    open: [{ id: two.id }],
    started: [{ id: one.id, slug: run?.slug }],
  })
  expect((await f.wl('log', run?.slug ?? '')).out).toContain(
    'Started from the maintenance routine dependencies: “Update titles-1.1.0”',
  )
  expect((await f.wl('status')).out).toContain('maintenance dependencies')
  // One run is not about the others, so its status leaves the open proposals out.
  expect((await f.wl('status', run?.slug ?? '')).out).not.toContain('open proposal')
  // The person started it, so the factory neither reports it nor answers for it.
  expect((await f.wl('factory', 'report', '--json')).json().items).toEqual([])

  const json = await f.wl('maintain', 'start', 'dependencies', two.id, '--json')
  expect(json.json().schema).toBe('wholeloop/plan-start@1')
})

it('keeps a dismissed proposal away, with its reason', async () => {
  const f = maintained()
  await f.bind()
  f.prints([one])
  await f.wl('maintain')
  expect((await f.wl('maintain', 'dismiss', 'dependencies', one.id)).code).toBe(2)
  const why = ['--reason', 'It waits for\nthe redesign']
  expect((await f.wl('maintain', 'dismiss', 'dependencies', one.id, ...why)).code).toBe(0)
  f.prints([])
  await f.wl('maintain')
  f.prints([one])
  expect(await list(f)).toMatchObject({
    open: [],
    dismissed: [{ id: one.id, reason: 'It waits for the redesign' }],
  })
  for (const step of ['start', 'show', 'dismiss']) {
    const refused = await f.wl(
      ...['maintain', step, 'dependencies', one.id],
      ...(step === 'dismiss' ? why : []),
    )
    expect(refused.code).toBe(3)
    expect(refused.err).toContain('was dismissed: It waits for the redesign.')
  }
  expect((await f.wl('maintain', 'show', 'dependencies', 'other')).err).toContain('no proposal')
  expect((await f.wl('maintain', 'licenses')).code).toBe(3)
})

it.each([
  ['merged', { open: [], started: [], dismissed: [] }],
  [
    'closed',
    {
      open: [],
      started: [],
      dismissed: [{ id: one.id, reason: 'its pull request was closed without a merge' }],
    },
  ],
  ['open', { open: [], started: [{ id: one.id, slug: one.id }], dismissed: [] }],
])('places a proposal whose pull request is %s on the host', async (state, expected) => {
  const f = maintained()
  const url = 'https://github.com/example/fixture/pull/7'
  const answer = { state: state.toUpperCase(), mergedAt: state === 'merged' ? '2026-12-01' : null }
  writeFileSync(join(f.bin, 'answer.json'), JSON.stringify(answer))
  writeExecutable(join(f.bin, 'gh'), '#!/bin/sh\ncat "$(dirname "$0")/answer.json"\n')
  await f.bind()
  f.prints([one])
  await f.wl('maintain')
  f.started(one).add({ type: 'pr.opened', url, number: 7 })
  expect(await list(f)).toMatchObject(expected)
  // It is not proposed again, whatever became of it.
  expect((await f.wl('maintain', 'start', 'dependencies', one.id)).code).toBe(3)
})

it('dismisses a proposal whose work was dropped, with the reason of the drop', async () => {
  const f = maintained()
  await f.bind()
  f.prints([one])
  await f.wl('maintain')
  f.started(one)
  expect((await f.wl('drop', one.id, 'The package is going away')).code).toBe(0)
  expect((await list(f)).dismissed[0].reason).toBe(
    'its work was dropped: The package is going away',
  )
})

it.each([
  ['maintenance.show', 'command', 'Choose another name'],
  ['maintenance.licenses', 'person', 'Use a command binding'],
])('refuses to bind %s to %s', async (point, channel, reason) => {
  const f = maintained()
  const refused = await f.wl('config', 'bind', point, channel, 'x')
  expect(refused.code).not.toBe(0)
  expect(refused.err).toContain(reason)
  expect(existsSync(join(f.store, 'config.json'))).toBe(false)
})

it('pins a granted routine to its command and counts what the factory started', async () => {
  const f = maintained()
  expect(
    (await f.wl('policy', 'grant', '--without-walls', '--maintain', 'dependencies=2')).code,
  ).toBe(3)
  await f.bind()
  for (const wrong of ['dependencies', 'dependencies=0', 'dependencies=1=2', '', 'a=1,a=2'])
    expect((await f.wl('policy', 'grant', '--without-walls', '--maintain', wrong)).code).not.toBe(0)
  const granted = await f.wl('policy', 'grant', '--without-walls', '--maintain', 'dependencies=2')
  expect(granted.code, granted.err).toBe(0)
  const line = 'Maintenance dependencies: 0 of 2 started in seven days, 0 of 2 unfinished'
  expect((await f.wl('policy', 'show')).out).toContain(line)
  f.prints([one, two])
  await f.wl('maintain')
  f.started(one, { policy: 'an-earlier-policy' })
  f.started(two)
  const use = async () => (await f.wl('policy', 'show', '--json')).json().maintenance[0]
  expect(await use()).toMatchObject({ limit: 2, started: 1, waiting: 2 })
  await f.bind('echo')
  expect((await use()).stopped).toContain('Its command changed after the grant.')
})
