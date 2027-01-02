// One project of a storm with its queue (#797). The factory is the real one, a new process for each look, and
// only the client, the code host and the tracker are stand-ins that fail when the plan of the storm says so.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { standInHost } from '../../src/hosts/stand-in.js'
import { endpoint } from '../../src/run/stage.js'
import { processState } from '../../src/shared/processes.js'
import { writeProgram } from '../../src/shared/stand-ins.js'
import { readFactory } from '../../src/state/factory.js'
import { withLocationEnv } from '../../src/state/location.js'
import type { RunState } from '../../src/state/run-state.js'
import { listRunning } from '../../src/state/running.js'
import { listRuns, type Unreadable } from '../../src/state/runs.js'
import {
  type InvalidEvent,
  readRepositoryState,
  writeRepositoryState,
  writeUserConfig,
} from '../../src/state/store.js'
import { inventProject } from '../../src/tour/invented.js'
import { LOGIN, writeExecutable } from '../smoke/executable.js'
import { asPerson } from '../smoke/person.js'
import type { Queue, StormTask } from './plan.js'
import type { Evidence, TaskEnd } from './rules.js'

const MINUTE = 60_000
/** One turn that spends too much has this many output tokens in one answer. Any other has ten. */
const ANSWER = 5000
const LIMIT = 3000
/** More looks than ten tasks need, with one fault or two in each one. */
const LOOKS = 60
/** Looks without anything new after which nothing more will come. */
const QUIET = 3
const STAND_INS = resolve('measure/storm/stand-ins')

const body = ({ id, faults }: StormTask) =>
  `${faults.includes('damaged') ? '' : 'Type: fix\n\n'}## Acceptance criteria\n- [ ] One more can be added — checked by test "adds ${id}"\n`

const SETTINGS = {
  ...{ 'run-client': 'storm-model', 'run-model': 'a-script', workspace: 'user' },
  ...{ 'review-model': 'another-script', 'review-minimum': 8, 'review-rounds': 1 },
  ...{ 'review-angles': 'correctness', 'factory-parallel': 1, 'queue-authors': 'maintainer' },
  ...{ 'client.storm-model': join(STAND_INS, 'client.mjs') },
}

const GRANT = [
  ...['policy', 'grant', '--without-walls', '--until', 'merged'],
  ...['--points', 'spec,result,ready,merge', '--review', 'angles'],
  ...['--runs', '50', '--tokens', `${LIMIT},900000`, '--hours', '4,24', '--expires', '30'],
]

/** Who cuts the power of the computer where a storm is played (#798). */
export interface Power {
  /** What the disk has of a project that was prepared long before. */
  settle(): void
  /** Takes the disk away, ends every process, and gives back what the disk has. */
  cut(moment: string): Promise<void>
}

/** Prepares the project, lets its factory work until nothing changes, and says what is left. */
export async function play(
  folder: string,
  queue: Queue,
  cli: string,
  power?: Power,
): Promise<Evidence> {
  mkdirSync(join(folder, 'bin'), { recursive: true })
  const clock = ['--import', join(folder, 'bin', 'clock.mjs')]
  const project = inventProject(folder, process.env, FILES, clock)
  const { bin, root, store } = project
  const at = (name: string) => join(bin, name)
  const write = (name: string, value: unknown) => writeFileSync(at(name), JSON.stringify(value))
  const read = (name: string) => JSON.parse(readFileSync(at(name), 'utf8'))
  const own = {
    ...{ WL_STORM: bin, WHOLELOOP_LATE_USAGE_MS: '0' },
    ...{ WL_SMOKE_PR: at('pulls'), WL_SMOKE_TASKS: at('tasks.json') },
    WL_SMOKE_FEEDBACK: at('feedback.json'),
  }
  const env: NodeJS.ProcessEnv = { ...project.env, ...own }
  // A client only receives the variables that it needs, so what it starts finds these ones here.
  writeFileSync(
    at('clock.mjs'),
    `${readFileSync(resolve('src/rehearse/stand-ins/clock.mjs'), 'utf8')}\nObject.assign(process.env, ${JSON.stringify(own)})\n`,
  )
  writeFileSync(at('ahead'), '0')
  standInHost(bin, clock)
  writeProgram(bin, 'gh', [...clock, join(STAND_INS, 'host.mjs')])
  writeProgram(bin, 'wl', [...clock, cli])
  writeProgram(bin, 'storm-model', [...clock, join(STAND_INS, 'model.mjs')])
  writeProgram(bin, 'service', [...clock, join(STAND_INS, 'service.mjs')])
  write(
    'tasks.json',
    queue.tasks.map((task, index) => ({
      ...{ id: String(task.id), title: `Add the sum ${task.id}`, body: body(task), state: 'open' },
      ...{ url: `https://tasks.invalid/sums/${task.id}`, position: index },
      author: task.faults.includes('stranger') ? 'reviewer-from-outside' : 'maintainer',
      // What it waits for cannot be read, so nobody knows whether it can start.
      ...(task.faults.includes('damaged') ? { blockedBy: 'something' } : {}),
    })),
  )
  write('board.json', { looks: 0, cut: queue.cut, policy: true, answer: ANSWER })
  write('feedback.json', {
    nextChecks: [
      {
        ...{ name: 'test', workflow: 'Checks', state: 'SUCCESS', bucket: 'pass', required: true },
        link: 'https://github.com/example/fixture/actions/runs/1/job/1',
      },
    ],
    merging: { required: ['test'] },
    commits: { default: 'success' },
  })
  writeFileSync(at('received.jsonl'), '')
  for (const { id, faults } of queue.tasks)
    for (const fault of faults) writeFileSync(at(`fault-${fault}-${id}`), '')
  if (queue.policyEnds !== undefined) writeFileSync(at(`fault-policy-${queue.policyEnds}`), '')

  const service = (what: string) => ({ channel: 'command', source: `service ${what}` })
  writeUserConfig(store, {
    ...SETTINGS,
    bindings: {
      'tasks.queue': service('queue'),
      'tasks.item': service('item'),
      'notify.person': service('message'),
    },
  })

  const said = new Map<string, string>()
  let cutting: Promise<void> | undefined
  /** One process of wl. Its id is there before its client or its host can ask for it. */
  const wl = async (
    args: string[],
    own: NodeJS.ProcessEnv,
    whileItWorks?: (pid: number, end: () => void) => void,
  ) => {
    await cutting
    const child = spawn(process.execPath, [...clock, cli, ...args], {
      ...{ cwd: root, env: own, stdio: ['ignore', 'ignore', 'pipe'] },
    })
    writeFileSync(at('factory.pid'), String(child.pid))
    let errors = ''
    child.stderr?.on('data', (chunk) => {
      errors += chunk
    })
    const look = () => {
      // Without its disk there is nothing to read.
      if (!cutting) whileItWorks?.(child.pid as number, () => child.kill())
    }
    const seen = setInterval(look, 25)
    const [code] = (await once(child, 'exit')) as [number | null]
    clearInterval(seen)
    await cutting
    return { code, errors }
  }
  // The policy of this invented project is granted by the script, as in the other measurements.
  writeExecutable(at('ps'), LOGIN)
  const { code, errors } = await wl(GRANT, asPerson(env))
  if (code !== 0) throw new Error(`The policy of the storm was not granted: ${errors}`)

  const here = <T>(act: () => T): T => withLocationEnv(env, act)
  const invalidEvents: InvalidEvent[] = []
  const unreadable: Unreadable[] = []
  const runs = () => here(() => listRuns(store, { repo: root }))
  power?.settle()
  /** The cuts that wait until wl has recorded what the code host answered. */
  const told = queue.tasks.flatMap(({ id, faults }) =>
    faults.flatMap((fault) =>
      fault.startsWith('cut-told-') ? [{ id, what: fault.slice(9) }] : [],
    ),
  )
  const recorded = ({ id, what }: (typeof told)[number]) => {
    const run = runs().find(({ tracker }) => tracker?.id === String(id))
    return Boolean(
      what === 'create' ? run?.pr : what === 'ready' ? run?.ready : run?.policyMerge?.commit,
    )
  }
  const powered = setInterval(() => {
    if (!power || cutting) return
    const now = existsSync(at('cut-now')) ? String(read('cut-now')) : undefined
    const index = now ? -1 : told.findIndex(recorded)
    if (!now && index < 0) return
    if (index >= 0) told.splice(index, 1)
    rmSync(at('cut-now'), { force: true })
    cutting = power.cut(now ?? 'told').finally(() => {
      cutting = undefined
    })
  }, 5)
  const person = setInterval(() => {
    if (!existsSync(at('policy-ends.json'))) return
    here(() => {
      const policy = readRepositoryState(store, 'policy', root) as Record<string, unknown>
      writeRepositoryState(store, 'policy', root, {
        ...{ ...policy, revoked: true, changedAt: new Date().toISOString() },
      })
    })
    write('board.json', { ...read('board.json'), policy: false })
    rmSync(at('policy-ends.json'))
  }, 10)
  try {
    let seen = ''
    for (let look = 1, quiet = 0; look <= LOOKS && quiet < QUIET; look += 1) {
      writeFileSync(at('ahead'), String(look * 6 * MINUTE))
      // The watch of a night, which goes on with what an end by force left. It looks once, works until nothing
      // else can start, and ends. The next one begins some minutes later.
      await wl(['factory', '--watch', '--interval', '1440'], env, (pid, end) => {
        const watch = here(() => readFactory(store, root))?.watch
        if (watch?.pid === pid && watch.pass && !watch.active.length) end()
      })
      const { notes = [], left = [] } = here(() => readFactory(store, root))?.watch ?? {}
      for (const { id, reason } of left) said.set(id, reason)
      for (const note of notes) if (/policy/i.test(note)) said.set('policy', note)
      const now = JSON.stringify([
        readFileSync(at('received.jsonl'), 'utf8'),
        runs().map(({ id, phase, headless }) => [id, phase, headless?.turns.length]),
      ])
      quiet = now === seen ? quiet + 1 : 0
      seen = now
    }
  } finally {
    clearInterval(person)
    clearInterval(powered)
  }

  const all = here(() => listRuns(store, { repo: root, invalidEvents, unreadable }))
  return {
    tasks: queue.tasks.map((task) => endOf(task, all, said)),
    received: readFileSync(at('received.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line)),
    left: [
      ...here(() => listRunning(store)).map(({ pid }) => `process ${pid} goes on`),
      ...heldLocks(store),
    ],
    unread: [
      ...unreadable.map(({ problem }) => problem),
      // A power cut can leave half of the last line, which wl knows and leaves out.
      ...invalidEvents.filter(({ cut }) => !(power && cut)).map((one) => JSON.stringify(one)),
    ],
  }
}

/** A lock whose owner is gone is taken over by the next one, so only one that holds something counts. */
function heldLocks(store: string): string[] {
  const folder = join(store, 'locks')
  if (!existsSync(folder)) return []
  return readdirSync(folder).flatMap((name) => {
    try {
      const owner = JSON.parse(readFileSync(join(folder, name), 'utf8'))
      return processState(owner) === 'same' ? [`lock ${name} is held by ${owner.pid}`] : []
    } catch {
      return [`lock ${name} does not say who holds it`]
    }
  })
}

function endOf(
  { id, faults }: StormTask,
  runs: readonly RunState[],
  said: ReadonlyMap<string, string>,
): TaskEnd {
  const run = runs.find(({ tracker }) => tracker?.id === String(id))
  const tokens = run?.headless?.turns.reduce((sum, turn) => sum + (turn.tokens ?? 0), 0) ?? 0
  const used = { tokens, limit: LIMIT, past: ANSWER }
  const own = { id, faults, used }
  if (!run) {
    const reason = said.get(String(id)) ?? said.get('policy')
    return { ...own, end: 'not taken', ...(reason ? { reason } : {}) }
  }
  if (run.policyMerge?.commit) return { ...own, end: 'merged' }
  const stop = run.factoryStop ?? run.headless?.stop
  // After its first line comes what it used, with seconds that are others in each storm.
  if (stop && stop.reason !== 'endpoint')
    return { ...own, end: 'stopped', reason: stop.message.split('\n')[0] ?? '' }
  const reached = endpoint(run)
  return { ...own, end: reached === 'ready' || reached === 'draft' ? reached : null }
}

const FILES = {
  'sum.js': 'module.exports = (value) => value\n',
  'sum.test.js':
    "const { test } = require('node:test')\nconst assert = require('node:assert/strict')\ntest('keeps a number', () => assert.equal(require('./sum.js')(1), 1))\n",
  '.wholeloop/config.json': `${JSON.stringify({ host: 'github', checks: [{ name: 'test', command: 'node --test --test-reporter=spec' }] }, null, 2)}\n`,
}
