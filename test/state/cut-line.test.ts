// A crash can cut the last line of a record short, and only that line is lost (#705).
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run as cli } from '../../src/cli/run.js'
import {
  appendEvent,
  appendWatchEvent,
  type InvalidEvent,
  invalidEventLine,
  readRun,
} from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const RUN = 'titles-1'
const reason = 'A reason — with ñ'

it('reads what comes after a line that was cut at any of its bytes', () => {
  const store = tempDir()
  const add = (words: string) =>
    appendEvent(store, RUN, '/project', { type: 'policy.not-reverted', reason: words })
  add('first')
  add(reason)
  const file = join(store, 'runs', RUN, 'events.jsonl')
  const whole = readFileSync(file)
  const start = whole.indexOf('\n') + 1
  // From nothing of the line to all of it without its end.
  for (let size = start; size < whole.length; size += 1) {
    writeFileSync(file, whole.subarray(0, size))
    add('next')
    add('last')
    const lost: InvalidEvent[] = []
    const words = readRun(store, RUN, lost).flatMap((event) =>
      event.type === 'policy.not-reverted' ? [event.reason] : [],
    )
    const kept = size === whole.length - 1
    expect(words, `cut at ${size}`).toEqual(['first', ...(kept ? [reason] : []), 'next', 'last'])
    const named = size === start || kept ? [] : [`Run ${RUN}, line 2`]
    expect(lost.map((one) => invalidEventLine(one).slice(0, `Run ${RUN}, line 2`.length))).toEqual(
      named,
    )
  }
})

it('names in wl doctor the line that was lost', async () => {
  const repo = tempRepo()
  const home = tempDir()
  const io = () =>
    memoryIo(repo, { ...process.env, HOME: home, WHOLELOOP_HOME: join(home, 'store') })
  const store = join(home, 'store')
  const event = { type: 'policy.not-reverted', reason } as const
  appendEvent(store, RUN, repo, event)
  const file = join(store, 'runs', RUN, 'events.jsonl')
  appendFileSync(file, readFileSync(file).subarray(0, 40))
  appendEvent(store, RUN, repo, event)
  const doctor = io()
  await cli(['doctor', '--json'], doctor)
  const { findings } = JSON.parse(doctor.stdout.join('\n'))
  expect(findings.filter(({ name }: { name: string }) => name === 'store event')).toEqual([
    expect.objectContaining({ ok: false, detail: expect.stringContaining(`Run ${RUN}, line 2`) }),
  ])
})

it('does the same in the log of a watch', () => {
  const store = tempDir()
  const add = () =>
    appendWatchEvent(store, 'watch-1', '/project', { type: 'plan.closed' } as never, new Date())
  add()
  const file = join(store, 'watch-logs', 'watch-1.jsonl')
  appendFileSync(file, '{"schema":')
  add()
  const lines = readFileSync(file, 'utf8').trim().split('\n')
  expect(lines).toHaveLength(3)
  expect(JSON.parse(lines[2] ?? '').run).toBe('watch-1')
})
