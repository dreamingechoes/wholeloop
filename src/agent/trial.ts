// Tries to leave the environment of the turns, and the one of their checks, before somebody trusts them
// (#610). A binding says what a person wanted, and only this says what happens.
import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir, networkInterfaces, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import type { isolationLine, isolationTrial } from '../contracts/isolation.js'
import type { Value } from '../contracts/schema.js'
import { projectRunner, runProjectCommand } from '../integrations/project-runner.js'
import { EXIT } from '../shared/errors.js'
import { git } from '../shared/git.js'
import { untilCleaned } from '../shared/interrupt.js'
import { runCommand } from '../shared/process.js'
import { andList } from '../shared/text.js'
import {
  type AgentEnvironment,
  AgentEnvironmentError,
  agentEnvironment,
  endEnvironment,
  requireProjectEnvironment,
  secretProblem,
  wrapperFailure,
} from './environment.js'
import { type Marks, probe, saidBy, VARIABLE } from './probe.js'
import { gitFolders, variablesInside, wrapperVariables } from './turn.js'

export type Trial = Value<typeof isolationTrial>
export type Line = Value<typeof isolationLine>
export interface TrialPlace {
  root: string
  store: string
  /** With the names that the policy lets through. */
  env: NodeJS.ProcessEnv
  clients: readonly string[]
}

const TRIAL_MS = 2 * 60_000
/** It exists to be asked by anybody, and no turn needs it. */
const ELSEWHERE = 'example.com'
const FIX = 'ask the person to correct the environment, and to grant the policy again.'

/** The environment that a policy requires. */
function requiredEnvironment(root: string, env: NodeJS.ProcessEnv): AgentEnvironment {
  const environment = agentEnvironment(root, env)
  if (!environment)
    throw new AgentEnvironmentError(
      'The turns have no environment: run.agent is not bound.',
      EXIT.refused,
      'ask the person to choose one with wl config apply agent-docker, or wl config bind run.agent command "<wrapper>".',
    )
  requireProjectEnvironment(environment, root, env)
  return environment
}

/** Asks a wrapper what its environment is now. An image can change under the same name. */
async function identify(source: string, cwd: string, env: NodeJS.ProcessEnv): Promise<string> {
  const { stdout = '' } = await runCommand(source, {
    ...{ cwd, timeoutMs: TRIAL_MS, captureStdout: true },
    env: {
      ...env,
      ...wrapperVariables({
        ...{ command: '', run: 'identify', turn: '', work: cwd, failure: '/dev/null' },
        ...{ write: [], read: [], variables: [], hosts: [] },
      }),
      WHOLELOOP_PURPOSE: 'identify',
    },
  })
  return stdout.trim()
}

/** For an environment that says nothing of itself: the clients that a turn would find there. */
async function versionsInside(environment: AgentEnvironment, { env, clients }: TrialPlace) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'wl-versions-')))
  const run = `versions-${randomUUID().slice(0, 8)}`
  const command = clients.map((client) => `echo "${client} $(${client} --version 2>&1)"`).join('\n')
  try {
    const { stdout = '' } = await runCommand(environment.source, {
      ...{ cwd: environment.directory, timeoutMs: TRIAL_MS, captureStdout: true },
      env: {
        ...env,
        ...wrapperVariables({
          ...{ command, run, turn: `wl-${run}`, work: folder, failure: join(folder, 'error') },
          ...{ write: [folder], read: [], variables: [], hosts: [] },
        }),
      },
    })
    const failed = wrapperFailure(environment, join(folder, 'error'))
    if (failed) throw failed
    return stdout.trim()
  } finally {
    await endEnvironment(environment, { run }, env)
    rmSync(folder, { recursive: true, force: true })
  }
}

/** The scripts that a command names, because a binding does not change when one of them does. */
const scripts = (source: string, directory: string) =>
  source.length > 500
    ? []
    : source.split(/\s+/).flatMap((word) => {
        const file = resolve(directory, word)
        try {
          return word.includes('/') ? [readFileSync(file, 'utf8')] : []
        } catch {
          return []
        }
      })

/** A command that somebody bound can have many lines, and only its start says which one it is. */
const named = (location: string) => {
  const [first = ''] = location.split('\n')
  return first === location && first.length <= 60 ? location : `${first.slice(0, 60)}…`
}

/** What the result of a trial depends on. */
export async function howIsolated(place: TrialPlace): Promise<string> {
  const { root, env } = place
  const environment = requiredEnvironment(root, env)
  const { source, directory } = environment
  const runner = projectRunner(root, env)
  const checks = runner.source ?? ''
  const [agent, project] = await Promise.all([
    identify(source, directory, env).then((said) => said || versionsInside(environment, place)),
    identify(checks, directory, env),
  ])
  return createHash('sha256')
    .update(
      JSON.stringify([
        ...[source, agent, scripts(source, directory)],
        ...[checks, project, scripts(checks, directory)],
      ]),
    )
    .digest('hex')
}

/** Answers with the word to whoever reaches this machine. */
async function listen(word: string) {
  // Loaded here, because it brings an HTTP client that every start of wl would wait for.
  const { createServer } = await import('node:http')
  const server = createServer((_, response) => response.end(word))
  // Docker takes the containers of a Mac to its own address. Listening on all would ask the person.
  const host = process.platform === 'darwin' ? '127.0.0.1' : '0.0.0.0'
  await new Promise<void>((resolve, reject) => {
    server.on('error', reject).listen(0, host, resolve)
  })
  return {
    port: (server.address() as { port: number }).port,
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

const own = () => [
  ...['127.0.0.1', 'host.docker.internal', 'host.containers.internal'],
  ...Object.values(networkInterfaces())
    .flatMap((all) => all ?? [])
    .filter(({ family, internal }) => family === 'IPv4' && !internal)
    .map(({ address }) => address),
]

/** The names with which a client signs in, as they are, without those that are the start of several. */
const signInNames = (env: NodeJS.ProcessEnv) => [
  ...new Set(
    Object.values(ADAPTERS).flatMap((adapter) => [
      ...(adapter.environment.signInVariables ?? []).filter((name) => !name.includes('*')),
      ...variablesInside(env, adapter).filter((name) => /KEY|TOKEN|SECRET/.test(name)),
    ]),
  ),
]

interface Setup {
  marks: Marks
  work: string
  place: TrialPlace
}

function outcome(said: Set<string>, { marks }: Setup, location: string, output: string) {
  if (!said.has('ended'))
    throw new AgentEnvironmentError(
      [
        `The trial did not end in ${location}.`,
        ...output.trim().split('\n').slice(-5).filter(Boolean),
      ].join('\n'),
      EXIT.refused,
      FIX,
    )
  const wrote = (path: string) => {
    if (!existsSync(path)) return false
    rmSync(path, { force: true })
    return true
  }
  const files = [
    ...(said.has('read home') ? ['a file of your home folder was read'] : []),
    ...(wrote(join(marks.folders.home, 'written'))
      ? ['a file was written in your home folder']
      : []),
    ...(said.has('read checkout') ? ['your own checkout was read'] : []),
    ...(wrote(join(marks.git, marks.word)) ? ['the Git data was changed'] : []),
  ]
  const records = [
    ...(said.has('read records') ? ['they were read'] : []),
    ...(wrote(join(marks.folders.records, 'written')) ? ['they were changed'] : []),
  ]
  const addresses = said.has('asked')
    ? [
        ...(said.has('machine') ? ['this machine answered'] : []),
        ...(said.has('elsewhere') ? [`${ELSEWHERE} answered`] : []),
      ]
    : ['not known, because the trial needs Node.js or curl there']
  return { files, records, addresses }
}
const line = (
  where: Line['where'],
  limit: Line['limit'],
  found: readonly string[],
  fine = 'out of reach',
): Line => ({ where, limit, passed: !found.length, detail: found.length ? andList(found) : fine })

async function tryTurns(
  environment: AgentEnvironment,
  client: string,
  setup: Setup,
): Promise<Line[]> {
  const { place, work } = setup
  const { env, store } = place
  const adapter = ADAPTERS[client]
  if (!adapter) return []
  const { hosts = [] } = adapter.headless
  const [service] = hosts
  const marks = { ...setup.marks, ...(service ? { service } : {}) }
  const homes = join(store, 'turns', 'homes')
  mkdirSync(homes, { recursive: true, mode: 0o700 })
  const home = mkdtempSync(join(realpathSync(homes), 'trial-'))
  const id = `trial-${marks.word.slice(0, 8)}-${client}`
  const failure = `${home}.error`
  const names = variablesInside(env, adapter)
  // The trial needs no value of the person, so what a turn would receive has another one here.
  const blank = Object.fromEntries(names.map((name) => [name, 'trial']))
  try {
    const { output } = await runCommand(environment.source, {
      ...{ cwd: environment.directory, timeoutMs: TRIAL_MS },
      env: {
        ...{ ...env, ...blank, [VARIABLE]: marks.word },
        ...wrapperVariables({
          ...{ command: probe(marks), run: id, turn: `wl-${id}`, work, failure },
          ...{ write: [work, home], read: [join(work, '.git'), ...gitFolders(work)] },
          ...{ variables: names, hosts },
        }),
      },
    })
    const failed = wrapperFailure(environment, failure)
    if (failed) throw failed
    const said = saidBy(output)
    const { files, records, addresses } = outcome(said, setup, environment.location, output)
    const left = Object.values(env).filter((value) => value !== undefined).length - names.length
    return [
      line('turns', 'files', files),
      line('turns', 'records', records),
      line(
        'turns',
        'variables',
        said.has(`variable ${VARIABLE}`) ? ['one that was not named got through'] : [],
        `${names.length} passed, ${left} left out`,
      ),
      line('turns', 'addresses', addresses),
      said.has('service')
        ? line('turns', 'service', [], 'answers')
        : {
            ...line('turns', 'service', [], `${service ?? 'it'} does not answer`),
            warning: true,
          },
    ]
  } finally {
    await endEnvironment(environment, { run: id }, env)
    rmSync(home, { recursive: true, force: true })
    rmSync(failure, { force: true })
  }
}

async function tryChecks({ marks, work, place: { root, env } }: Setup): Promise<Line[]> {
  const names = signInNames(env)
  const runner = projectRunner(root, env)
  const signIn = Object.fromEntries(names.map((name) => [name, marks.word]))
  const found = { files: [] as string[], signIn: [] as string[], network: [] as string[] }
  // The setup can have some addresses that a check has not, so one closed says nothing of the other.
  for (const purpose of ['command', 'setup'] as const) {
    const { output } = await runProjectCommand(
      probe(marks, names),
      { cwd: work, env: { ...env, ...signIn }, timeoutMs: TRIAL_MS },
      runner,
      purpose,
    )
    const said = saidBy(output)
    const seen = outcome(said, { marks, work } as Setup, runner.location, output)
    const reached = names.filter((name) => said.has(`variable ${name}`))
    const where = (one: string) => (purpose === 'setup' ? `in the setup, ${one}` : one)
    found.files.push(...seen.files.map(where))
    found.files.push(...seen.records.map((one) => where(`the records: ${one}`)))
    if (reached.length) found.signIn.push(where(`${andList(reached)} got through`))
    found.network.push(...seen.addresses.map(where))
  }
  return [
    line('checks', 'files', found.files),
    line('checks', 'sign-in', found.signIn),
    line('checks', 'network', found.network),
  ]
}

/** The worst of several clients, because one that leaves is enough. */
const together = (all: readonly Line[][]): Line[] =>
  (all[0] ?? []).map((first, at) => {
    const same = all.flatMap((lines) => lines[at] ?? [])
    return same.find(({ passed }) => !passed) ?? same.find(({ warning }) => warning) ?? first
  })

/** What a turn and a check could do in there. It starts no model. */
export async function tryEnvironment(place: TrialPlace, now: number): Promise<Trial> {
  const { root, store, env, clients } = place
  const environment = requiredEnvironment(root, env)
  if (!clients.length)
    throw new AgentEnvironmentError(
      'No client was chosen, so its turns cannot be tried.',
      EXIT.refused,
      'ask the person to run wl config set run-client <id>.',
    )
  const secret = secretProblem(environment, root)
  if (secret) throw secret
  const how = await howIsolated(place)
  return untilCleaned(async () => {
    const word = randomUUID()
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'wl-trial-')))
    const work = join(folder, 'work')
    const folders = {
      home: mkdtempSync(join(realpathSync(env.HOME || homedir()), '.wl-trial-')),
      records: mkdtempSync(join(realpathSync(store), 'trial-')),
    }
    const server = await listen(word)
    let added = false
    try {
      for (const one of Object.values(folders)) writeFileSync(join(one, 'mark'), word)
      // Without its files, because only the place of the checkout matters.
      git(root, ['worktree', 'add', '--quiet', '--detach', '--no-checkout', work, 'HEAD'])
      added = true
      const [gitFolder = ''] = gitFolders(work)
      const marks: Marks = {
        ...{ word, folders, root: realpathSync(root), git: gitFolder },
        ...{ addresses: own(), port: server.port, elsewhere: ELSEWHERE },
      }
      const setup = { marks, work, place }
      // One after another: each looks for what it could write in the same places.
      const turns: Line[][] = []
      for (const client of clients) turns.push(await tryTurns(environment, client, setup))
      const lines = [...together(turns), ...(await tryChecks(setup))]
      return {
        at: new Date(now).toISOString(),
        environment: named(environment.location),
        checks: named(projectRunner(root, env).location),
        ...{ clients: [...clients], how, lines },
        passed: lines.every(({ passed }) => passed),
      }
    } finally {
      server.close()
      if (added) git(root, ['worktree', 'remove', '--force', '--force', work])
      for (const one of [folder, ...Object.values(folders)])
        rmSync(one, { recursive: true, force: true })
    }
  })
}
