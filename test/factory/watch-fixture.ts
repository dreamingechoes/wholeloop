// Drive a watch with a scripted clock. Each idle wait jumps to its end and runs the next action, so
// a test covers days of passes without real waiting, and a watch that outlives its script fails.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { run } from '../../src/cli/run.js'
import { type StayOptions, stayFactory } from '../../src/factory/stay.js'
import type { Clock } from '../../src/shared/clock.js'
import { readFactory } from '../../src/state/factory.js'
import { withLocationEnv } from '../../src/state/location.js'
import { findRun, listRuns } from '../../src/state/runs.js'
import { appendEvent, readRun } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { fixture } from './fixture.js'

type Action = (now: number) => unknown
/** How often a run looks at the checks of its pull request. A pass is always further away. */
const HOST_MS = 15_000

export function watchFixture() {
  const f = fixture()
  const sends = join(f.project, '..', 'notifications.jsonl')
  const active = () => readFactory(f.store, f.project)?.watch?.active ?? []

  /**
   * `during` runs once, while the first work is in progress. `host` runs each time that a run waits
   * for the checks of its pull request, which takes no real time either.
   */
  function scriptedClock(actions: Action[], start: number, during?: Action, host?: Action) {
    let now = start
    let interrupt = during
    const waits: number[] = []
    const clock: Clock = {
      now: () => now,
      async sleep(until, wake) {
        if (host && until - now <= HOST_MS) {
          now = until
          return void (await host(now))
        }
        if (active().length && interrupt) {
          await interrupt(now)
          interrupt = undefined
        }
        while (active().length && !wake()) await new Promise((resolve) => setTimeout(resolve, 10))
        if (wake()) return
        waits.push(until)
        now = Math.max(now, until)
        const action = actions.shift()
        if (!action) throw new Error('The watch went on after its script ended.')
        await action(now)
      },
    }
    return { clock, waits }
  }

  async function watch(
    actions: Action[],
    {
      args = [],
      start = Date.now(),
      during,
      host,
    }: { args?: string[]; start?: number; during?: Action; host?: Action } = {},
  ) {
    const { clock, waits } = scriptedClock(actions, start, during, host)
    const io = { ...memoryIo(f.project, f.env), clock }
    const code = await run(['factory', '--watch', '--client', 'opencode', '--json', ...args], io)
    const text = io.stdout.join('\n')
    return {
      code,
      text,
      waits,
      report: text.startsWith('{') ? JSON.parse(text) : null,
      err: io.stderr,
    }
  }

  /** The same for a watch that stays. It ends when an action calls `leave`, as a signal would. */
  async function stay(
    actions: ((now: number, leave: () => void) => unknown)[],
    options: Partial<StayOptions> & { start?: number } = {},
  ) {
    const { start = Date.now(), ...given } = options
    let leave = () => {}
    const { clock } = scriptedClock(
      actions.map((action) => (now: number) => action(now, leave)),
      start,
    )
    const io = { ...memoryIo(f.project, f.env), clock }
    const code = await withLocationEnv(f.env, () =>
      stayFactory({
        ...{ root: f.project, store: f.store, io, options: { client: 'opencode' } },
        listen(end) {
          leave = end
          return () => {}
        },
        ...given,
      }),
    )
    return { code, said: io.stdout }
  }

  return {
    ...f,
    watch,
    stay,
    stop: () => f.command(['factory', 'stop']),
    runFor: (item: string) => {
      const found = listRuns(f.store, { repo: f.project }).find(
        ({ tracker }) => tracker?.id === item,
      )
      if (!found) throw new Error(`No run for item ${item}.`)
      return found
    },
    events: (slug: string) =>
      readRun(f.store, findRun(f.store, f.project, slug)?.id ?? '').map((event) => event),
    /** Bind a notifier that logs what it received and exits with the given code. */
    async notifier(code = 0) {
      const file = join(f.project, '..', 'notify.mjs')
      writeFileSync(
        file,
        `import { appendFileSync } from 'node:fs'
const told = Object.entries(process.env).filter(([name]) => name.startsWith('WHOLELOOP_NOTIFY_'))
appendFileSync(${JSON.stringify(sends)}, JSON.stringify(Object.fromEntries(told)) + '\\n')
process.exit(${code})
`,
      )
      await f.scripted('config', 'bind', 'notify.person', 'command', `node ${file}`, '--user')
    },
    sent(): Record<string, string>[] {
      try {
        return readFileSync(sends, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
      } catch {
        return []
      }
    },
    /** A run from an earlier pass that stopped for the person, without a client turn. */
    parked(item: { number: number; title: string; body: string; url: string }, slug: string) {
      const id = `${slug}-fixture`
      const session = { client: 'opencode', id: 'fixture-parked' }
      const add = (event: Parameters<typeof appendEvent>[3]) =>
        appendEvent(f.store, id, f.project, event)
      add({
        type: 'plan.started',
        slug,
        workType: 'fix',
        idea: item.title,
        issue: item.number,
        tracker: { id: String(item.number), title: item.title, body: item.body, url: item.url },
      })
      add({ type: 'headless.started', client: 'opencode', model: null })
      add({
        type: 'headless.turn',
        turn: {
          step: 'plan',
          at: new Date().toISOString(),
          seconds: 1,
          tokens: 4,
          recorded: [],
          message: 'Which character should mark a shortened title?',
          session,
        },
      })
      add({
        type: 'headless.stopped',
        stop: {
          reason: 'person',
          step: 'plan',
          message: 'The plan turn ended without the required recorded progress.',
          next: `wl run ${slug} --reply "<answer>"`,
        },
      })
      return id
    },
  }
}
