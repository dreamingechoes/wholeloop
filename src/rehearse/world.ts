// The invented project where one situation of a trial happens (#688). wl runs there as programs of its own,
// so ending one is the same as what a restart does, and several situations can go on at the same time.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { workingTree } from '../build/tree.js'
import type { Config } from '../check/config.js'
import { moveBinding } from '../factory/move.js'
import { taskBindings } from '../factory/queue.js'
import { itemBinding } from '../factory/task-now.js'
import { startPlan } from '../plan/start.js'
import { DAY, type Policy } from '../policy/policy.js'
import { canRefuse } from '../rollout/exposure.js'
import { interrupted } from '../shared/interrupt.js'
import { runCommand } from '../shared/process.js'
import { standIn, writeProgram } from '../shared/stand-ins.js'
import { withLocationEnv } from '../state/location.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import {
  appendEvent,
  keepGrant,
  newRunId,
  writeRepositoryState,
  writeUserConfig,
} from '../state/store.js'
import { type Invented, inventProject } from '../tour/invented.js'
import { CORRECT, FILES, NEW_TESTS } from '../tour/project.js'
import { specPath } from '../workspace/paths.js'
import type { Carried } from './settings.js'
import { LIMIT_LEAST, RESERVED, SUMMARY, specOf, TASK } from './text.js'

const MODEL = 'rehearsed-model'
const MINUTE = 60_000
/** Only ends what would never end. A situation takes seconds. */
const LONGEST_MS = 5 * MINUTE

/** One thing that a service was asked to do, as the service wrote it down. */
interface Received {
  service: string
  what: string
  to?: number | string
  text?: string
  commit?: string
}

type Change = 'create' | 'ready' | 'merge'
type TaskChange = { state?: string; body?: string; assignees?: string[]; author?: string }
/** An account that the invented code host does not let write, and that no setting names. */
export const STRANGER = 'a-visitor'

export interface World extends Invented {
  policy: Policy
  /** What a person does, now or right after the host did something. wl only finds out by looking. */
  task(change: TaskChange, after?: Change): void
  taskNow(): { body: string }
  /** Somebody else takes the task. With settings that allow it, only a closed one is over. */
  giveAway(after: Change): void
  numbers(values: Record<string, string>): void
  /** What the host says of the checks. `requires` are the names that the branch asks for, and `late` is one more. */
  pipeline(says: { checks?: string; main?: string; requires?: string[]; late?: string }): void
  /** Happens once, the next time that somebody asks for that change. */
  fault(name: `ends-${Change}` | `loses-${Change}` | `lowers-${'number' | 'change'}`): void
  /** What the script that plays the model writes in the plan. */
  plan(spec: string): void
  /** Does this while a turn of that step is open, and says whether there was one. */
  during(step: 'build', act: () => void): Promise<boolean>
  revoke(): void
  /** One look of the factory, this long after the last one. */
  pass(minutes?: number): Promise<void>
  /** Looks again until this is true, and at most this often. */
  passes(most: number, done?: () => boolean, minutes?: number): Promise<void>
  wl(...args: string[]): Promise<string>
  /** Builds the change and lets a person merge it, for what comes after a merge. */
  mergedByPerson(): Promise<void>
  received(service?: string, what?: string): Received[]
  specFile(): string
  /** The commit of a branch of the origin, or nothing. */
  onOrigin(branch: string): string
  /** Why wl did not take the task, in its words. */
  refused(): string | undefined
  /** The only record of wl that a trial reads, for what no service hears of. */
  run(): RunState | undefined
  flag(): number
}

const LEFT_OUT = ['isolated', 'maintain', 'signals', 'goals', 'queue', 'task', 'move'] as const

/** The part of a grant that an invented project can have. */
function policyIn(given: Policy, root: string, now: number): Policy {
  const rest = { ...given }
  // What an invented project does not have, or what is bound again to its own commands.
  for (const part of LEFT_OUT) delete rest[part]
  const at = new Date(now).toISOString()
  return {
    ...rest,
    ...{ root, id: newRunId('policy'), revoked: false, grantedAt: at, changedAt: at },
    // The days of the trial go by at once, and it is about what the policy does while it is valid.
    expiresAt: new Date(now + 90 * DAY).toISOString(),
    ...{ paths: ['.'], forbid: [], variables: [] },
    // A script plays the model, and it only has the invented project.
    withoutWalls: true,
    maxDiff: Math.max(given.maxDiff, LIMIT_LEAST.maxDiff),
    runs: Math.max(given.runs, LIMIT_LEAST.runs),
    tokens: {
      run: Math.max(given.tokens.run, LIMIT_LEAST.tokens),
      day: Math.max(given.tokens.day, LIMIT_LEAST.tokens),
    },
    seconds: {
      run: Math.max(given.seconds.run, LIMIT_LEAST.seconds),
      day: Math.max(given.seconds.day, LIMIT_LEAST.seconds),
    },
  }
}

export interface Given {
  grant: Policy
  carried: Carried
  /** The program that this wl is, which the processes of the trial start again. */
  cli: string
  env: NodeJS.ProcessEnv
}

/** Why a look did not take the task, when it says so. */
function whyNot(answer: string): string | undefined {
  try {
    const { message, factory } = JSON.parse(answer) as {
      message?: string
      factory?: { notes?: string[] }
    }
    const about = `Item ${TASK.id}: `
    return message ?? factory?.notes?.find((note) => note.startsWith(about))?.slice(about.length)
  } catch {
    return undefined
  }
}

const quoted = (word: string) => `'${word.replaceAll("'", `'\\''`)}'`

/**
 * Prepare that project in a folder. Everything that it would ask outside answers from files of the
 * same folder.
 */
export function openWorld(folder: string, { grant, carried, cli, env: own }: Given): World {
  const { checks } = JSON.parse(FILES['.wholeloop/config.json'] ?? '{}')
  const shared = (settings: Config) => ({
    '.wholeloop/config.json': `${JSON.stringify({ ...settings, checks }, null, 2)}\n`,
  })
  // Whatever says a date has to be in the same day as wl.
  const clock = ['--import', join(folder, 'bin', 'clock.mjs')]
  const project = inventProject(folder, own, { ...FILES, ...shared({}) }, clock)
  const { bin, env, root, store, git } = project
  const at = (name: string) => join(bin, name)
  for (const name of ['clock.mjs', 'client.mjs', 'model.mjs', 'service.cjs'])
    writeFileSync(at(name), standIn(name))
  const timed = (name: string, file: string) => writeProgram(bin, name, [...clock, file])
  timed('wl', cli)
  timed(MODEL, at('model.mjs'))
  writeProgram(bin, 'service', [at('service.cjs')])
  const write = (name: string, value: unknown) => writeFileSync(at(name), JSON.stringify(value))
  const read = (name: string) => JSON.parse(readFileSync(at(name), 'utf8'))

  const kind = grant.kinds[0] ?? 'fix'
  const states = /(?:^|,)\s*queued\s*=\s*([^,]+)/.exec(
    String(carried.shared['queue-states'] ?? carried.person['queue-states'] ?? ''),
  )
  const queued = states?.[1]?.trim() ?? 'Ready'
  const takesAssigned =
    (carried.person['queue-assigned'] ?? carried.shared['queue-assigned']) === 'take'
  // Where only some names count, the task is of one that every layer has.
  const layers = [carried.shared, carried.person].map((layer) => layer['queue-authors'])
  const named = [...(grant.authors ?? []), ...layers]
    .filter((rule) => rule && rule !== 'writers' && rule !== 'anyone')
    .map((rule) => String(rule).split(','))
  const trusted =
    named[0]?.find((name) => named.every((names) => names.includes(name))) ?? 'an-owner'
  write('board.json', { queued })
  const { slug: _slug, ...task } = TASK
  write('task.json', {
    ...{ ...task, body: `Type: ${kind}\n\n${TASK.body}` },
    ...{ state: 'open', assignees: [], card: queued, author: trusted },
  })
  write('numbers.json', {})
  write('flag.json', { percent: 0 })
  write('host.json', { checks: 'pass', main: 'success' })
  write('change.json', {
    files: { 'titles.js': CORRECT, 'titles.test.js': NEW_TESTS },
    subject: `${kind}(titles): collapse repeated spaces`,
    spec: specOf(grant),
    summary: SUMMARY,
    reserved: RESERVED,
    slug: TASK.slug,
  })
  writeFileSync(at('ahead'), '0')
  writeFileSync(at('received.jsonl'), '')

  const service = (...args: string[]) => ({
    channel: 'command',
    source: [quoted(at('service')), ...args].join(' '),
  })
  const settings: Config = {
    [`client.${MODEL}`]: at('client.mjs'),
    'run-client': MODEL,
    // Reserved checks need another model than the one that builds, and both need a name.
    'run-model': 'a-script',
    'reserve-model': 'another-script',
    workspace: 'user',
    bindings: {
      'tasks.queue': service('queue'),
      ...(grant.task ? { 'tasks.item': service('item') } : {}),
      ...(grant.comment ? { 'tasks.comment': service('comment') } : {}),
      ...(grant.move ? { 'tasks.move': service('card') } : {}),
      ...(grant.learn?.followUps ? { 'tasks.track': service('track') } : {}),
      'notify.person': service('message'),
      'metric.errors': service('number', 'errors'),
      'metric.signups': service('number', 'signups'),
      ...Object.fromEntries(
        (grant.expose?.flags ?? []).map(({ flag, change }) => [
          flag,
          {
            ...service('flag', flag),
            // What the person's own command can do when somebody was faster, this one can do too.
            change: `${quoted(at('service'))} flag {flag} {percent}${canRefuse(change) ? ' {from}' : ''}`,
          },
        ]),
      ),
    },
  }
  writeUserConfig(store, settings)

  const here = <T>(act: () => T): T => withLocationEnv(env, act)
  let ahead = 0
  const now = () => Date.now() + ahead
  const give = (policy: Policy) => {
    writeRepositoryState(store, 'policy', root, policy)
    keepGrant(store, policy.id, policy)
  }
  const policy = here(() => {
    const flags = grant.expose?.flags.map((flag) => ({
      ...flag,
      read: service('flag', flag.flag).source,
      change: `${quoted(at('service'))} flag {flag} {percent}${canRefuse(flag.change) ? ' {from}' : ''}`,
    }))
    const item = itemBinding(root, store)?.fingerprint
    const move = grant.move ? moveBinding(root, store)?.fingerprint : undefined
    const { fingerprint: queue } = taskBindings(root, store)
    return {
      ...policyIn(grant, root, now()),
      ...(queue ? { queue } : {}),
      ...(item ? { task: item } : {}),
      ...(move ? { move } : {}),
      ...(grant.expose && flags ? { expose: { ...grant.expose, flags } } : {}),
    }
  })
  give(policy)

  const command = async (args: string[]) => {
    const result = await runCommand(['wl', ...args].map(quoted).join(' '), {
      ...{ cwd: root, env, timeoutMs: LONGEST_MS, captureStdout: true },
    })
    if (interrupted()) throw new Error('The trial was interrupted.')
    return result
  }
  const received: World['received'] = (service, what) =>
    readFileSync(at('received.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Received)
      .filter((one) => (!service || one.service === service) && (!what || one.what === what))
  const wl: World['wl'] = async (...args) => {
    const { exitCode, output, stdout } = await command(args)
    if (exitCode !== 0) throw new Error(`wl ${args[0]} ended with ${exitCode}: ${output.trim()}`)
    return stdout ?? ''
  }
  let refusal: string | undefined
  let settled = false
  /** What a person did before the trial starts was not done under the settings that it is about. */
  const settle = () => {
    if (settled) return
    settled = true
    writeUserConfig(store, { ...carried.person, ...settings })
    const files = Object.entries({ ...carried.angles, ...shared(carried.shared) })
    for (const [name, text] of files) {
      mkdirSync(dirname(join(root, name)), { recursive: true })
      writeFileSync(join(root, name), text)
    }
    git('add', '-A')
    if (!git('status', '--porcelain')) return
    git('commit', '--quiet', '-m', 'chore: add the settings')
    git('push', '--quiet', 'origin', 'main')
  }
  const world: World = {
    ...project,
    ...{ policy, received, wl },
    task: (change, after) =>
      write(after ? `then-${after}.json` : 'task.json', { ...read('task.json'), ...change }),
    taskNow: () => read('task.json'),
    giveAway: (after) =>
      world.task(takesAssigned ? { state: 'closed' } : { assignees: ['somebody'] }, after),
    numbers: (values) => write('numbers.json', values),
    pipeline: (says) => write('host.json', { ...read('host.json'), ...says }),
    fault: (name) => writeFileSync(at(`fault-${name}`), ''),
    plan: (spec) => write('change.json', { ...read('change.json'), spec }),
    async during(step, act) {
      writeFileSync(at(`pause-${step}`), '')
      const pass = world.pass()
      let ended = false
      const end = pass.finally(() => {
        ended = true
      })
      end.catch(() => {})
      while (!existsSync(at('paused')) && !ended)
        await new Promise((resolve) => setTimeout(resolve, 25))
      const open = existsSync(at('paused'))
      if (open) act()
      rmSync(at('paused'), { force: true })
      await end
      return open
    },
    revoke: () =>
      writeRepositoryState(store, 'policy', root, {
        ...{ ...policy, revoked: true, changedAt: new Date(now()).toISOString() },
      }),
    async pass(minutes = 6) {
      settle()
      ahead += minutes * MINUTE
      writeFileSync(at('ahead'), String(ahead))
      const { output, stdout = '' } = await command(['factory', '--json'])
      // Its words help when a trial finds something, and nothing is decided by them.
      appendFileSync(at('passes.log'), output)
      refusal = whyNot(stdout) ?? refusal
    },
    async passes(most, done = () => false, minutes = 6) {
      for (let count = 0; count < most && !done(); count += 1) await world.pass(minutes)
    },
    async mergedByPerson() {
      // The person of the invented project approves and merges, so only the policy that is tried is left.
      const own: Policy = {
        ...policyIn(grant, root, now()),
        ...{ until: 'draft', points: ['spec', 'result'], integration: null },
      }
      for (const point of ['merge', 'release', 'expose', 'learn', 'review', 'reserved'] as const)
        delete own[point]
      give(own)
      const { id, title, body, url, assignees } = read('task.json')
      const { slug } = TASK
      await here(() =>
        startPlan(
          ['--type', kind, '--', slug, TASK.title],
          { cwd: root, env, out() {}, err() {} },
          { tracker: { id, title, body, url, assignees } },
        ),
      )
      const by = ['--by', 'policy']
      writeFileSync(world.specFile(), read('change.json').spec)
      await wl('plan', 'check', slug)
      await wl('plan', 'approve', slug, ...by)
      await wl('build', 'start', slug)
      const { files, subject } = read('change.json')
      const work = resolve(root, world.run()?.worktree ?? '.')
      for (const [name, text] of Object.entries<string>(files))
        writeFileSync(join(work, name), text)
      await wl('check', '--for', slug)
      const reviewed = world.run()
      if (!reviewed) throw new Error('The work of the trial has no record.')
      // Only a person records a review, and nobody can be asked here.
      here(() =>
        appendEvent(store, reviewed.id, root, {
          type: 'policy.reviewed',
          review: { tree: workingTree(work), findings: [], heard: 'no session' },
        }),
      )
      await wl('build', 'commit', slug, '--message', subject, ...by)
      await wl('pr', slug, '--no-wait')
      const { commit, branch } = world.run() ?? {}
      git('merge', '--quiet', '--ff-only', branch ?? '')
      git('push', '--quiet', 'origin', 'main')
      project.pull({
        ...{ state: 'MERGED', isDraft: false, mergedAt: new Date(now()).toISOString() },
        mergeCommit: { oid: commit },
      })
      writeFileSync(at('received.jsonl'), '')
      give(policy)
    },
    specFile: () => here(() => specPath(root, TASK.slug)),
    onOrigin: (branch) => git('ls-remote', 'origin', `refs/heads/${branch}`).split(/\s/)[0] ?? '',
    refused: () => refusal,
    run: () => here(() => listRuns(store, { repo: root })[0]),
    flag: () => read('flag.json').percent,
  }
  return world
}
