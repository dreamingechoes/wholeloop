// Recorded runs at fixed times, read by the person's own terminal unless a case says otherwise.
import { readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { LOGIN, writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import { systemClock } from '../../src/shared/clock.js'
import type { NewEvent } from '../../src/state/events.js'
import { appendEvent } from '../../src/state/store.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

export const START = Date.UTC(2026, 11, 1, 10)
export const minute = (value: number) => new Date(START + value * 60_000)
const model = { client: 'opencode', model: 'fixture/builder' }
const session = { client: 'opencode', id: 'one' }

export const turn = (step: 'plan' | 'build', extra: object = {}): NewEvent => ({
  type: 'headless.turn',
  turn: {
    step,
    at: minute(0).toISOString(),
    seconds: 60,
    tokens: 1000,
    recorded: [],
    session,
    ...model,
    ...extra,
  },
})
export const stop = (
  reason: 'endpoint' | 'refused' | 'person' | 'limit' | 'client' | 'timeout',
  message: string,
  next = 'Review the recorded work.',
  step: 'plan' | 'build' = 'plan',
): NewEvent => ({ type: 'headless.stopped', stop: { reason, message, next, step } })
export const started: NewEvent = { type: 'headless.started', ...model }
export const taken = (slug: string, title = 'Default titles'): NewEvent => ({
  type: 'plan.started',
  slug,
  workType: 'fix',
  tracker: { id: '7', title, body: '', url: 'https://tracker.invalid/7' },
})
export const QUESTION = 'Which text replaces an empty title?'
export const asked = (slug: string, message = QUESTION): NewEvent[] => [
  started,
  turn('plan', { message }),
  stop(
    'person',
    'The plan turn ended without the required recorded progress.',
    `wl run ${slug} --reply "<answer>"`,
  ),
]
export const committed: NewEvent[] = [
  { type: 'plan.approved', hash: 'spec' },
  { type: 'build.started', branch: 'fix/titles', base: 'a', limit: 3 },
  {
    type: 'check.recorded',
    attempt: 1,
    passed: true,
    tree: 'b',
    checks: [{ name: 'test', passed: true }],
  },
  { type: 'build.committed', commit: 'aabbccddee', tree: 'b' },
]
export const opened: NewEvent = {
  type: 'pr.opened',
  number: 7,
  url: 'https://github.com/example/fixture/pull/7',
}

export function recorded() {
  const repo = tempRepo()
  const store = tempDir()
  const bin = tempDir()
  const calls = join(bin, 'calls')
  writeFileSync(calls, '')
  writeExecutable(join(bin, 'ps'), LOGIN)
  // Reading must never start a client or ask the code host.
  for (const name of ['gh', 'glab', 'opencode', 'claude', 'codex'])
    writeExecutable(
      join(bin, name),
      `#!/usr/bin/env node\nrequire('node:fs').appendFileSync(${JSON.stringify(calls)}, '${name}\\n')\n`,
    )
  const own = isolatedClientEnv()
  // Its look is not what these cases read.
  const env = { ...own, TERM: 'dumb', WHOLELOOP_HOME: store, PATH: [bin, own.PATH].join(delimiter) }
  return {
    repo,
    store,
    calls: () => readFileSync(calls, 'utf8'),
    log: (slug: string) => readFileSync(join(store, 'runs', slug, 'events.jsonl'), 'utf8'),
    /** One event a minute, starting at the given one. */
    add(slug: string, at: number, ...events: NewEvent[]) {
      events.forEach((event, index) => {
        appendEvent(store, slug, repo, event, minute(at + index))
      })
    },
    async wl(
      args: string[],
      {
        at = 24 * 60,
        terminal = true,
        extra = {},
      }: {
        at?: number
        terminal?: boolean
        extra?: NodeJS.ProcessEnv
      } = {},
    ) {
      const io = {
        ...memoryIo(repo, { ...env, ...extra }),
        terminal,
        clock: { ...systemClock, now: () => minute(at).getTime() },
      }
      const code = await run(args, io)
      return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
    },
  }
}
