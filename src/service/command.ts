// wl factory service: keep the watch of this repository working after a restart (#548). It shows
// what it would write first, because work that starts by itself has to be asked for by its name.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, resolve } from 'node:path'
import type { factoryServiceReport } from '../contracts/factory.js'
import type { Value } from '../contracts/schema.js'
import { factoryReportFor, printFactory } from '../factory/report.js'
import { factoryClients } from '../factory/work.js'
import { policySummary } from '../policy/policy.js'
import { account } from '../shared/account.js'
import { parse } from '../shared/args.js'
import { patience, systemClock } from '../shared/clock.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { versionWords } from '../shared/installed.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { canRun, findOnPath } from '../shared/path-command.js'
import { runCommand } from '../shared/process.js'
import { shellWord } from '../shared/shell.js'
import { saveIntake } from '../state/intake.js'
import { storeRoot } from '../state/location.js'
import {
  readHold,
  saveHold,
  serviceGone,
  serviceLines,
  serviceLog,
  serviceStanding,
} from '../state/service.js'
import {
  definitionFile,
  definitionText,
  isFor,
  programIn,
  type System,
  serviceNames,
  shellCommand,
  systemOf,
} from './definition.js'
import { type ClientSignIn, signInLine, signInOf } from './signin.js'
import { type Services, servicesOf } from './system.js'

export const SERVICE = [
  'wl factory service [status] [--json]',
  'wl factory service install [--interval <minutes>] [--parallel <n>] [--client <id>] [--model <id>] [--apply] [--json]',
  'wl factory service remove [--apply] [--json]',
  'wl factory service check [--client <id>] [--model <id>] [--json]',
] as const
export const STARTS = 'wl factory start [--json]'

type Report = Value<typeof factoryServiceReport>
const CHECK_MS = 60_000
const LOG_LINES = 5
const ANSWER_MS = 20_000
/** The PATH that a system gives to the services of a person. Their shell adds the rest. */
const BARE_PATH = '/usr/bin:/bin:/usr/sbin:/sbin'

interface Place {
  root: string
  store: string
  io: Io
  system: System
  services: Services
  name: string
  file: string
  /** What the file has now, or null without one. */
  text: string | null
}

function placeOf(root: string, store: string, io: Io, platform: NodeJS.Platform): Place {
  const system = systemOf(platform)
  if (!system)
    throw new CliError(
      `wl knows no way to install a service on ${platform}.`,
      EXIT.refused,
      'keep wl factory --watch --stay alive with another tool, as docs/guides/factory.md shows.',
    )
  const home = io.env.HOME || homedir()
  const places = serviceNames(system, root).map((name) => {
    const file = definitionFile(system, name, home)
    return { name, file, text: existsSync(file) ? readFileSync(file, 'utf8') : null }
  })
  // The short name may already belong to another repository with the same folder name.
  const place =
    places.find(({ text }) => text !== null && isFor(system, text, root)) ??
    places.find(({ text }) => text === null)
  if (!place)
    throw new CliError(
      'Two files with the names of this service belong to something else.',
      EXIT.refused,
      `look at ${places.map(({ file }) => file).join(' and ')}.`,
    )
  return { root, store, io, system, services: servicesOf(system, io.env, root), ...place }
}

/**
 * The wl that runs now, by the path that the person used. Its link stays when a package is updated,
 * and the file behind it can move.
 */
function programOf(io: Io): string {
  const program = io.program ?? findOnPath('wl', io.env)
  if (program && canRun(program)) return resolve(program)
  throw new CliError(
    'The service needs a wl that is installed, and this one is not a program by itself.',
    EXIT.refused,
    'install wl, or run npm link in its clone, and use that wl.',
  )
}

/**
 * Runs wl as the service would: from the person's shell, without a terminal and without what this
 * one has in its environment. What only works here is found before anything is installed.
 */
async function fromService({ root, store, io }: Place, program: string, args: readonly string[]) {
  const { name, shell: own } = account()
  const [shell = '/bin/sh', ...rest] = shellCommand({
    ...{ root, program },
    shell: own,
    args: ['factory', 'service', 'check', ...args, '--json'],
  })
  const bare: NodeJS.ProcessEnv = {
    HOME: io.env.HOME || homedir(),
    ...(name ? { USER: name, LOGNAME: name } : {}),
    SHELL: shell,
    PATH: BARE_PATH,
  }
  for (const name of ['TMPDIR', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS'])
    if (io.env[name]) bare[name] = io.env[name]
  const { stdout = '' } = await runCommand([shell, ...rest].map(shellWord).join(' '), {
    cwd: root,
    env: bare,
    timeoutMs: CHECK_MS,
    captureStdout: true,
  })
  // The files of the shell can print something of their own first.
  const start = stdout.lastIndexOf('{\n  "schema": "wholeloop/')
  let found: { store?: string; clients?: ClientSignIn[]; message?: string } = {}
  try {
    found = JSON.parse(stdout.slice(start))
  } catch {
    // It said nothing that can be read, which the next lines explain.
  }
  if (!found.store)
    throw new CliError(
      found.message
        ? `wl does not work from your login shell: ${found.message}`
        : 'wl did not answer from your login shell, which is where the service starts it.',
      EXIT.refused,
      `see why with: ${[shell, ...rest].map(shellWord).join(' ')}`,
    )
  if (found.store !== store)
    throw new CliError(
      `From your login shell wl uses another store, ${found.store}, and here it uses ${store}.`,
      EXIT.refused,
      'set WHOLELOOP_HOME in the files of your shell, or leave it out here.',
    )
  return found.clients ?? []
}

const wait = (env: NodeJS.ProcessEnv) => patience(env, 'WHOLELOOP_SERVICE_MS', ANSWER_MS)

/**
 * Whether the process that the system just started left its record. The trial above has the rights of
 * this terminal, and the system can give its services less, so only this shows that it works.
 */
async function answers({ root, store, io }: Place, since: number): Promise<boolean> {
  const answered = () => {
    const service = serviceStanding(store, root)
    return Boolean(service && !service.stale && Date.parse(service.started) >= since)
  }
  await systemClock.sleep(Date.now() + wait(io.env), answered)
  return answered()
}

const short = (file: string, env: NodeJS.ProcessEnv) =>
  env.HOME && file.startsWith(`${env.HOME}/`) ? `~${file.slice(env.HOME.length)}` : file

async function reportOf(place: Place): Promise<Report> {
  const { root, store, services, name, file, text, system } = place
  const process = serviceStanding(store, root)
  const { loaded, exit } = await services.state(name)
  const program = text === null ? null : programIn(system, text, root)
  const log = serviceLog(store, root)
  const last = existsSync(log)
    ? readFileSync(log, 'utf8').trimEnd().split('\n').slice(-LOG_LINES)
    : []
  return {
    system,
    name,
    file,
    installed: text !== null,
    loaded,
    ...(program ? { program, ...(canRun(program) ? {} : { gone: true as const }) } : {}),
    ...(exit === undefined ? {} : { exit }),
    held: readHold(store, root)?.held ?? false,
    ...(process ? { process } : {}),
    log,
    ...(last.length ? { last } : {}),
  }
}

/** Why a service that is installed may not run. The system keeps no words of it, only a number. */
const endedLines = ({ exit, system }: Pick<Report, 'exit' | 'system'>) => [
  ...(exit ? [`The last time that the system started it, it ended with ${exit}.`] : []),
  ...(system === 'launchd'
    ? [
        'macOS can keep a service out of an external disk or of a folder such as Documents. When it asks, allow it, or look in System Settings, Privacy & Security, Files & Folders.',
      ]
    : []),
]

function statusLines(
  { installed, loaded, held, file, name, process, log, last, ...ended }: Report,
  io: Io,
) {
  if (!installed && (!process || process.stale || process.state === 'ended'))
    return [
      'No factory service is installed for this repository.',
      'See what it would write with: wl factory service install',
    ]
  const alive = process && !process.stale && process.state !== 'ended'
  return [
    installed
      ? `${name} is installed${loaded ? '' : ', and the system has not loaded it'}: ${short(file, io.env)}`
      : 'No service is installed, and something else keeps the watch alive.',
    ...(alive
      ? process.state === 'watching' && !held
        ? [
            `It works since ${process.since} (process ${process.pid}, ${versionWords(process.wl)}). See wl status.`,
          ]
        : []
      : ['It is not running now.', ...(loaded ? endedLines(ended) : [])]),
    ...(ended.gone
      ? [
          `The wl that it starts is gone: ${ended.program}. Nothing else takes its place. Install the service again with the wl that you want: wl factory service install --apply`,
        ]
      : []),
    ...(alive && process.before
      ? [`It works with wl ${process.wl} now, and before with wl ${process.before}.`]
      : []),
    ...serviceLines(process ?? null, held),
    ...(process?.failures && process.failure && process.state === 'watching'
      ? [`Errors in a row before this start: ${process.failures}. ${process.failure}`]
      : []),
    ...(last ? [`Log: ${short(log, io.env)}`, ...last.map((line) => `  ${line}`)] : []),
  ]
}

const OPTIONS = {
  interval: { type: 'string' },
  parallel: { type: 'string' },
  client: { type: 'string' },
  model: { type: 'string' },
  apply: { type: 'boolean' },
  json: { type: 'boolean' },
} as const

/**
 * `wl factory service`. It writes nothing in the system without `--apply`. It ends with an error
 * when the service was installed and did not answer.
 */
export async function factoryService(
  args: string[],
  io: Io,
  root: string,
  store = storeRoot(io.env),
  platform: NodeJS.Platform = process.platform,
): Promise<number> {
  const [sub = 'status', ...rest] = args[0]?.startsWith('-') ? ['status', ...args] : args
  const [STATUS, INSTALL, REMOVE, CHECK] = SERVICE
  const json = { json: OPTIONS.json }

  if (sub === 'status') {
    const { values } = parse(rest, json, STATUS)
    const report = await reportOf(placeOf(root, store, io, platform))
    if (values.json) printJson(io, 'wholeloop/factory-service@1', report)
    else io.out(statusLines(report, io).join('\n'))
    return EXIT.ok
  }

  if (sub === 'check') {
    const { client, model } = OPTIONS
    const { values } = parse(rest, { client, model, ...json }, CHECK)
    const { policy } = policySummary(store, root)
    const names = factoryClients({ root, store, io, options: values }, policy ?? { until: 'draft' })
    const clients = await Promise.all(names.map((name) => signInOf(name, root, io.env)))
    if (values.json) printJson(io, 'wholeloop/factory-service-check@1', { store, clients })
    else io.out(clients.map(signInLine).join('\n'))
    return clients.some(({ state }) => ['signed out', 'not found'].includes(state))
      ? EXIT.negative
      : EXIT.ok
  }

  if (sub === 'install') {
    const { values } = parse(rest, OPTIONS, INSTALL)
    const given = (['interval', 'parallel', 'client', 'model'] as const).flatMap((key) =>
      values[key] === undefined ? [] : [`--${key}`, values[key]],
    )
    const place = placeOf(root, store, io, platform)
    const { system, services, name, file } = place
    const command = ['factory', '--watch', '--stay', ...given]
    const program = programOf(io)
    const text = definitionText(system, name, {
      root,
      program,
      shell: account().shell,
      args: command,
    })
    const own = given.filter((_, at) =>
      ['--client', '--model'].includes(given[at - (at % 2)] ?? ''),
    )
    const clients = await fromService(place, program, own)
    const already = place.text === text && (await services.state(name)).loaded
    const missing = await services.missing()
    let answered: boolean | undefined
    if (values.apply && !already) {
      // The system keeps the definition that it loaded, so a changed one needs a new start.
      await services.unload(name)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, text)
      // Asking for the service is also asking it to go on, whatever an earlier stop said.
      saveHold(store, root, false)
      const loading = Date.now()
      await services.load(name, file)
      answered = await answers(place, loading)
    }
    const done = already ? 'already' : values.apply ? 'installed' : undefined
    const runs = `wl ${command.map(shellWord).join(' ')}`
    if (values.json)
      printJson(io, 'wholeloop/factory-service@1', {
        ...(await reportOf({ ...place, text: done ? text : place.text })),
        runs,
        content: text,
        clients,
        ...(missing.length ? { missing } : {}),
        ...(done ? { done } : {}),
        ...(answered === undefined ? {} : { answered }),
      })
    else
      io.out(
        [
          already
            ? 'Already installed, with these options:'
            : values.apply
              ? 'Installed, for your user only:'
              : `This file would be ${place.text === null ? 'written' : 'changed'}, for your user only:`,
          `  ${short(file, io.env)}`,
          `It runs: ${runs}`,
          'It starts when you sign in, and again if it fails. It does not run while the machine sleeps.',
          ...(policySummary(store, root).active
            ? []
            : ['It waits until there is a policy: wl policy grant.']),
          ...clients.map(signInLine),
          ...missing.flatMap(({ why, command: own }) => [why, `  ${own}`]),
          ...(answered === false
            ? [
                `The system has it, and wl has not answered from there after ${wait(io.env) / 1000} seconds.`,
                ...endedLines({ system, ...(await services.state(name)) }),
              ]
            : []),
          done
            ? 'Look at it with wl factory service status. End it with wl factory stop.'
            : `Install it with: ${['wl factory service install', ...given.map(shellWord), '--apply'].join(' ')}`,
        ].join('\n'),
      )
    return answered === false ? EXIT.negative : EXIT.ok
  }

  if (sub === 'remove') {
    const { apply } = OPTIONS
    const { values } = parse(rest, { apply, ...json }, REMOVE)
    const place = placeOf(root, store, io, platform)
    const { services, name, file } = place
    const { loaded } = await services.state(name)
    const already = place.text === null && !loaded
    const working = serviceStanding(store, root)?.state === 'watching'
    if (values.apply && !already) {
      await services.unload(name)
      rmSync(file, { force: true })
    }
    const done = already ? 'already' : values.apply ? 'removed' : undefined
    if (values.json)
      printJson(io, 'wholeloop/factory-service@1', {
        ...(await reportOf({ ...place, text: done ? null : place.text })),
        ...(done ? { done } : {}),
      })
    else
      io.out(
        already
          ? 'No factory service is installed for this repository.'
          : [
              `${values.apply ? 'Removed' : 'This would end the service and remove'}: ${short(file, io.env)}`,
              ...(working
                ? ['Work in progress is left as it is, and wl factory --watch goes on with it.']
                : []),
              ...(values.apply ? [] : ['Remove it with: wl factory service remove --apply']),
            ].join('\n'),
      )
    return EXIT.ok
  }
  throw usageError('Use status, install, remove or check.', SERVICE.join('\nor '))
}

/** wl factory start: the person takes back their stop, and a service that has ended starts. */
export async function startFactory(
  args: string[],
  io: Io,
  root: string,
  store = storeRoot(io.env),
  platform: NodeJS.Platform = process.platform,
): Promise<number> {
  const { values } = parse(args, { json: OPTIONS.json }, STARTS)
  const ended = readHold(store, root)?.now
  saveHold(store, root, false)
  // Going on is also the answer to the tasks that stopped in a row for one cause (#549).
  saveIntake(store, root, { after: new Date(io.clock?.now() ?? Date.now()).toISOString() })
  const service = serviceStanding(store, root)
  const alive = service && service.state !== 'ended' && !serviceGone(service)
  const place = alive ? null : placeOf(root, store, io, platform)
  if (place) {
    if (place.text === null && ended) {
      const next =
        'Start one here with wl factory --watch, or for good with wl factory service install.'
      if (values.json) printJson(io, 'wholeloop/factory-service@1', await reportOf(place))
      else io.out(`The factory can take work again. ${next}`)
      return EXIT.ok
    }
    if (place.text === null)
      throw new CliError(
        'Nothing keeps a factory alive in this repository.',
        EXIT.refused,
        'start one here with wl factory --watch, or for good with wl factory service install.',
      )
    if ((await place.services.state(place.name)).loaded) await place.services.start(place.name)
    else await place.services.load(place.name, place.file)
  }
  if (values.json) printFactory(io, factoryReportFor(root, store, io), true)
  else io.out('The factory goes on. See it with wl status.')
  return EXIT.ok
}
