// Runs one turn in the environment that run.agent names (#609). The wrapper starts the client with folders
// at the paths they have here, so the turn reads and writes the same names as it would on this machine.
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import type { ClientAdapter } from '../install/adapter.js'
import { EXIT } from '../shared/errors.js'
import { git } from '../shared/git.js'
import { runTurn } from '../shared/headless.js'
import { forIsolatedTurn } from '../shared/isolated.js'
import { endGroup } from '../shared/processes.js'
import { shellWord } from '../shared/shell.js'
import type { Silence, Silent } from '../shared/silence.js'
import { checkNames, matches } from '../shared/variables.js'
import { refusedCall } from './allowed.js'
import { type Answer, answerCalls, type Call, inside, openCalls } from './calls.js'
import {
  type AgentEnvironment,
  AgentEnvironmentError,
  agentEnvironment,
  endEnvironment,
  requireProjectEnvironment,
  secretProblem,
  wrapperFailure,
} from './environment.js'
import { dropWorkLinks, strayLink } from './links.js'
import { callsFolder, homeOf, keepSession, leftOf } from './records.js'

export interface EnvironmentTurn {
  environment: AgentEnvironment
  adapter: ClientAdapter
  args: string[]
  /** What the adapter adds for this turn, such as its permissions. */
  settings: NodeJS.ProcessEnv | undefined
  root: string
  store: string
  work: string
  /** The run or the review that the turn belongs to. */
  id: string
  /** Whose home it uses. Turns at the same time have one each, and those of a run share theirs. */
  home: string
  slug: string | undefined
  /** The turn only reads its checkout, so nothing there can be written. */
  reads?: boolean
  /** What tells a wl of this turn its step and its limits. */
  marks: NodeJS.ProcessEnv
  /** The environment of the caller, without its own client session. */
  env: NodeJS.ProcessEnv
  limit: number
  stopOnLine?: (line: string) => boolean
  started?: (pid: number) => void
  /** How long its client can say nothing. */
  silence?: Silence
}

export interface TurnResult {
  output: string
  code: number | null
  error?: string
  /** Its client stopped working, for this long. */
  silent?: Silent
  /** The environment did not start, so the client never worked. */
  unavailable?: AgentEnvironmentError
}

/** What a program needs to print well. The folders and the tools of this machine are not there. */
const PLAIN = ['LANG', 'LANGUAGE', 'LC_*', 'TZ', 'TERM', 'NO_COLOR']
const CALL_MS = 30 * 60_000

/**
 * The names whose values go into the environment. Where a client keeps its files is a place of this
 * machine, so it stays out unless the person named it.
 */
export function variablesInside(
  env: NodeJS.ProcessEnv,
  { environment }: Pick<ClientAdapter, 'environment'>,
): string[] {
  const named = matches([...PLAIN, ...(checkNames(env) ?? [])])
  const signsIn = matches(environment.signInVariables ?? [])
  const { configVariables } = environment
  return Object.keys(env)
    .filter((name) => named(name) || (signsIn(name) && !configVariables.includes(name)))
    .filter((name) => env[name] !== undefined)
    .sort()
}

const own = (path: string) => mkdirSync(path, { recursive: true, mode: 0o700 })

/** Git here trusts what this file names, so the turn can read it and not change it. */
function pinned(work: string) {
  const file = join(work, '.git')
  const read = () =>
    lstatSync(file, { throwIfNoEntry: false })?.isFile() ? readFileSync(file, 'utf8') : undefined
  const before = read()
  /** Puts it back, and says whether it had to. */
  const restore = () => {
    if (before === undefined || read() === before) return false
    rmSync(file, { recursive: true, force: true })
    writeFileSync(file, before)
    return true
  }
  return { file, restore }
}

/** What the wrapper of an environment is told, for a turn and for a trial of its limits. */
interface Inside {
  command: string
  run: string
  turn: string
  work: string
  write: string[]
  read: string[]
  variables: string[]
  hosts: readonly string[]
  failure: string
}

/**
 * What the wrapper is told. This is the contract with whoever writes one, so names are only added.
 */
export const wrapperVariables = (inside: Inside): NodeJS.ProcessEnv => ({
  WHOLELOOP_PURPOSE: 'turn',
  WHOLELOOP_COMMAND: inside.command,
  WHOLELOOP_RUN: inside.run,
  WHOLELOOP_TURN: inside.turn,
  WHOLELOOP_WORKTREE: inside.work,
  WHOLELOOP_WRITE: inside.write.join('\n'),
  WHOLELOOP_READ: inside.read.join('\n'),
  WHOLELOOP_VARIABLES: inside.variables.join('\n'),
  WHOLELOOP_HOSTS: inside.hosts.join(','),
  WHOLELOOP_WRAPPER_ERROR: inside.failure,
})

/** The folders of Git that a checkout needs to be read, which can be outside it. */
export const gitFolders = (work: string) => [
  ...new Set(
    git(work, ['rev-parse', '--path-format=absolute', '--git-common-dir', '--git-dir'])
      .split('\n')
      .filter(Boolean),
  ),
]

/** Removes what the turns of a run left when their wl died, here and in the environment. */
export async function endLeftovers(
  root: string,
  store: string,
  id: string,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  const environment = agentEnvironment(root, env)
  // Nobody ran there if there is no folder, also when the binding is new.
  const left = leftOf(store, id)
  if (!environment || !left.length) return
  await endEnvironment(environment, { run: id }, env)
  for (const name of left) rmSync(join(callsFolder(store), name), { recursive: true, force: true })
}

/**
 * Run one turn there and remove what it leaves. An environment that cannot start comes back as
 * `unavailable`, and the turn does not run here instead.
 */
export async function runInEnvironment(turn: EnvironmentTurn): Promise<TurnResult> {
  const { environment, adapter, root, store, id, env } = turn
  requireProjectEnvironment(environment, root, env)
  const work = realpathSync(turn.work)
  const secret = secretProblem(environment, work)
  if (secret) return { output: '', code: null, unavailable: secret }
  const home = realpathSync(homeOf(store, turn.home))
  // The turns of a run come one after another, so one that is still there was not removed. The readers
  // of a review work at the same time.
  if (!turn.reads)
    try {
      await endLeftovers(root, store, id, env)
    } catch (error) {
      if (!(error instanceof AgentEnvironmentError)) throw error
      return { output: '', code: null, unavailable: error }
    }
  own(callsFolder(store))
  const calls = mkdtempSync(join(realpathSync(callsFolder(store)), `${id}~`))
  const name = `wl-${calls.slice(-6)}-${id}`.slice(0, 60).replace(/[^\w-]/g, '-')
  const [session = ''] = adapter.environment.sessionVariables
  openCalls(calls, session)
  const checkout = pinned(work)
  // It is next to the calls and not among them, so that the turn cannot write it.
  const failure = `${calls}.error`
  const given = { ...turn.settings, ...turn.marks }
  const settings = Object.entries(given).flatMap(([key, value]) =>
    value === undefined ? [] : [`${key}=${shellWord(value)}`],
  )
  const start = (args: readonly string[]) =>
    `exec ${[adapter.id, ...args].map(shellWord).join(' ')}`
  const { insideSandbox } = adapter.headless
  const command = [
    `cd ${shellWord(work)} || exit`,
    `export HOME=${shellWord(home)} PATH=${shellWord(join(calls, 'bin'))}:"$PATH" ${settings.join(' ')}`,
    // A login shell starts from the PATH of the system, and some clients use one for each command.
    `for file in .profile .bash_profile .zprofile; do printf 'PATH="%s:$PATH"\\n' ${shellWord(join(calls, 'bin'))} > "$HOME/$file"; done`,
    ...(insideSandbox
      ? [`[ "$WHOLELOOP_SANDBOX" != outer ] || ${start(insideSandbox(turn.args))}`]
      : []),
    start(turn.args),
  ].join('\n')
  const outside = forIsolatedTurn(env, environment.location)
  const working = new Set<number>()

  async function answer(call: Call): Promise<Answer> {
    const refuse = (message: string) => ({ code: EXIT.refused, out: '', err: `${message}\n` })
    const cwd = inside(work, call.cwd)
    if (!cwd) return refuse('Run wl from the checkout of this turn.')
    const refused = refusedCall(call.args, turn.slug)
    if (refused) return refuse(refused)
    if (checkout.restore()) return refuse('The .git file of this checkout cannot change.')
    const link = strayLink(work)
    if (link) return refuse(`${link} is a link that leads out of the checkout. Remove it first.`)
    if (call.session) keepSession(store, adapter.id, call.session, home)
    let leader = 0
    const { output, stderr, code, error } = await runTurn(
      'wl',
      call.args,
      cwd,
      { ...outside, ...turn.marks, ...(call.session ? { [session]: call.session } : {}) },
      CALL_MS,
      undefined,
      (pid) => {
        leader = pid
        working.add(pid)
      },
    )
    working.delete(leader)
    return {
      code: code ?? EXIT.unexpected,
      out: output,
      // Only what kept wl from running at all, because its own exit code says the rest.
      err: stderr || (code === null ? `${error ?? 'wl did not answer'}\n` : ''),
    }
  }

  const answering = answerCalls(calls, answer)
  let result: TurnResult
  try {
    result = await runTurn(
      'sh',
      ['-c', environment.source],
      environment.directory,
      {
        ...env,
        ...wrapperVariables({
          ...{ command, run: id, turn: name, work, failure },
          write: [...(turn.reads ? [] : [work]), home, calls],
          // A folder comes before what is inside it, so a wrapper can take them in this order.
          read: [...(turn.reads ? [work] : []), ...gitFolders(work), checkout.file],
          variables: variablesInside(env, adapter),
          hosts: adapter.headless.hosts ?? [],
        }),
      },
      turn.limit,
      turn.stopOnLine,
      turn.started,
      {
        records: { run: id, ends: { ...environment, run: id, turn: name } },
        ...(turn.silence ? { silence: turn.silence } : {}),
      },
    )
    const unavailable = wrapperFailure(environment, failure)
    if (unavailable) result = { ...result, unavailable }
  } finally {
    // A turn that was cut takes with it what it had asked for, as it does on this machine.
    await Promise.all([...working].map(endGroup))
    await answering.close()
    checkout.restore()
    dropWorkLinks(work)
  }
  try {
    await endEnvironment(environment, { run: id, turn: name }, env)
  } catch (error) {
    if (!(error instanceof AgentEnvironmentError)) throw error
    // Its folder stays, which is how the next pass knows that something can still be there.
    return { ...result, unavailable: result.unavailable ?? error }
  }
  rmSync(calls, { recursive: true, force: true })
  rmSync(failure, { force: true })
  const link = turn.reads ? undefined : strayLink(work)
  return link && !result.unavailable
    ? { ...result, error: `${link} is a link that leads out of the checkout.` }
    : result
}
