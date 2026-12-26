// What the code host shows after wl asked it for something, also when wl did not live to hear it (#690).
import { once } from 'node:events'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { QUEUE } from '../../measure/smoke/factory.js'
import { findRun } from '../../src/state/runs.js'
import { readProof } from '../../src/view/proof/read.js'
import { merging } from '../factory/merge-fixture.js'
import { controller } from '../helpers/crash.js'
import { tempDir } from '../helpers/temp.js'

const RELEASED = ['--until', 'released', '--points', 'spec,result,ready,merge,release']
const LOOK = 'state,isDraft,headRefOid'

/** Goes between wl and the command of the host. Each way to fail is used once. */
async function hosted(queue: (typeof QUEUE)[number][] = [QUEUE[0]], ...policy: string[]) {
  const f = await merging(queue, ...policy)
  const folder = tempDir()
  const file = (name: string) => join(folder, name)
  writeExecutable(
    file('gh'),
    `#!/bin/sh
PATH="\${PATH#"${folder}${delimiter}"}"
call=$(printf '%s' "$*" | tr '\\n' ' ')
printf '%s\\n' "$call" >> "${file('calls')}"
one() { [ -e "${folder}/$1" ] && case "$call" in $(cat "${folder}/$1")) rm "${folder}/$1"; return 0 ;; esac; return 1; }
if one deaf; then exit 0; fi
if one down; then echo 'HTTP 502: Bad Gateway' >&2; exit 1; fi
gh "$@"
code=$?
if [ -e "${file('cut')}" ]; then
  case "$call" in $(cat "${file('cut')}")) ;; *) exit $code ;; esac
  if [ -e "${file('after')}" ] && ! grep -rqF "$(cat "${file('after')}")" "$WHOLELOOP_HOME/runs"; then exit $code; fi
  rm "${file('cut')}"
  # wl runs the pull request step in a process of its own, and here the factory ends with it.
  case "$call" in pr\\ create*|pr\\ ready*) kill -9 "$(/bin/ps -o ppid= -p "$PPID" | tr -d ' ')" ;; esac
  kill -9 "$PPID"
fi
exit $code
`,
  )
  f.env.PATH = `${folder}${delimiter}${f.env.PATH}`
  return {
    ...f,
    /** The first call like this one ends well and does nothing, or has no answer, or ends wl. */
    fail: (way: 'deaf' | 'down' | 'cut' | 'after', call: string) => writeFileSync(file(way), call),
    proof: (slug: string) =>
      readProof(findRun(f.store, f.project, slug)?.id ?? '', {
        ...{ store: f.store, env: f.env, now: Date.now() },
      }),
    waits: (way: string) => existsSync(file(way)),
    calls: () => readFileSync(file('calls'), 'utf8').trim().split('\n'),
    seen: (action: string, item?: string) => f.run(item).seen?.find((one) => one.action === action),
    told: (words: string) => f.sent().filter((told) => JSON.stringify(told).includes(words)),
  }
}

it.concurrent('says what the host showed of each step, with one more reading for two of them', async () => {
  const f = await hosted([QUEUE[0]], ...RELEASED)
  for (const _ of [1, 2, 3, 4]) await f.pass()
  expect(f.run().phase).toBe('released')
  const where = 'on the code host'
  expect(f.run().seen?.map(({ at: _, ...one }) => one)).toEqual([
    { action: 'draft', result: 'seen', asked: 'as a draft', where },
    { action: 'ready', result: 'seen', asked: 'ready for review', where },
    { action: 'merge', result: 'seen', asked: 'main', where },
    { action: 'release', result: 'seen', asked: expect.stringMatching(/^[0-9a-f]{7}$/), where },
  ])
  // The merge and the release were read before, and nothing reads them again.
  expect(f.calls().filter((call) => call.endsWith(LOOK))).toHaveLength(2)
  expect(await f.scripted('log', f.run().slug)).toMatch(
    /Pull request opened: \S+ · Seen on the code/,
  )
  const line = 'Seen afterwards: its pull request, that it is ready, its merge, its release.'
  expect(await f.scripted('factory', 'report')).toContain(`  ${line}`)
  expect(await f.scripted('policy', 'report')).toContain(`${f.run().slug}: ${line}`)
  const proof = await f.proof(f.run().slug)
  expect(proof.decisions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ step: 'merge', seen: 'Seen on the code host.' }),
    ]),
  )
  expect(proof).not.toHaveProperty('different')
})

it.concurrent('waits with a change that the host did not mark ready, says it once and goes on with the rest', async () => {
  const f = await hosted([QUEUE[0], QUEUE[1]])
  f.fail('deaf', 'pr\\ ready*')
  const wait = () => undefined
  const { code, text } = await f.watch([wait, wait, wait, wait, f.stop, f.stop], {
    args: ['--interval', '5'],
  })
  expect(code, text).toBe(0)
  const wrong = QUEUE.map(({ number }) => String(number)).find(
    (item) => f.seen('ready', item)?.result === 'different',
  )
  expect(f.seen('ready', wrong)).toMatchObject({ found: 'it is a draft' })
  expect(f.told('Seen on the code host: it is a draft')).toHaveLength(1)
  const other = String(QUEUE.map(({ number }) => number).find((item) => String(item) !== wrong))
  expect(f.run(wrong).policyMerge).toBeUndefined()
  expect(f.run(other).policyMerge?.commit).toBeTruthy()
  expect(f.calls().filter((call) => call.startsWith('pr ready'))).toHaveLength(2)
  const proof = await f.proof(f.run(wrong).slug)
  expect(proof.different).toEqual([
    'Its pull request was marked ready. Seen on the code host: it is a draft.',
  ])
})

it.concurrent('does not know what a silent host did, and settles it with the next reading', async () => {
  const f = await hosted()
  f.fail('down', `*${LOOK}`)
  await f.pass()
  const states = f
    .events(f.run().slug)
    .flatMap((event) => (event.type === 'factory.seen' ? [event.seen] : []))
    .filter(({ action }) => action === 'draft')
  expect(states[0]).toMatchObject({
    result: 'not known',
    reason: 'the code host did not answer',
  })
  await f.pass()
  expect(f.seen('draft')?.result).toBe('seen')
})

it.concurrent.each([
  ['draft', 'pr\\ create*', 'pr create'],
  ['ready', 'pr\\ ready*', 'pr ready'],
  ['merge', '*/merge\\ *', '/merge '],
  ['release', 'pr\\ view*', ''],
])(
  'settles the %s of a wl that ended before it heard the answer',
  async (action, pattern, once_) => {
    const f = await hosted([QUEUE[0]], ...RELEASED)
    if (action === 'release') f.fail('after', '"policy.released"')
    f.fail('cut', pattern)
    for (let tries = 0; f.waits('cut') && tries < 5; tries++) {
      const child = controller(['factory', '--client', 'opencode', '--json'], f.project, f.env)
      await once(child, 'exit')
    }
    expect(f.waits('cut')).toBe(false)
    // Only a watch takes up again what another one left in the middle.
    const wait = () => undefined
    const { code, text } = await f.watch([wait, wait, wait, wait, f.stop, f.stop], {
      args: ['--interval', '5'],
    })
    expect(code, text).toBe(0)
    expect(f.seen(action)).toMatchObject({ result: 'seen' })
    expect(f.run().phase).toBe('released')
    if (once_) expect(f.calls().filter((call) => call.includes(once_))).toHaveLength(1)
  },
)

it.concurrent('does not release what was merged with another commit, and says it once', async () => {
  const f = await hosted([QUEUE[0]], ...RELEASED)
  f.fail('cut', '*/merge\\ *')
  for (let tries = 0; f.waits('cut') && tries < 5; tries++)
    await once(controller(['factory', '--client', 'opencode', '--json'], f.project, f.env), 'exit')
  f.pull(f.run().pr?.number ?? 0, { headRefOid: 'e'.repeat(40) })
  for (const _ of [1, 2, 3]) await f.pass()
  expect(f.seen('merge')).toMatchObject({
    result: 'different',
    found: expect.stringContaining('it was merged with the commit eeeeeee, and not '),
  })
  expect(f.run().phase).toBe('in review')
  expect(f.types()).not.toContain('policy.released')
  expect(f.sent()).toHaveLength(1)
})
