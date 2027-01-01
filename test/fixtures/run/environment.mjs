#!/usr/bin/env node
// Stands in for a container: the client gets the variables that wl names and no other, and it goes on
// without the wrapper that started it until somebody removes it by the name of its turn.
import { spawn } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

const { env } = process
const folder = dirname(process.argv[1])
const turns = join(folder, 'turns')
const lines = (name) => (env[name] ?? '').split('\n').filter(Boolean)
const purpose = env.WHOLELOOP_PURPOSE
const [run, turn] = [env.WHOLELOOP_RUN, env.WHOLELOOP_TURN]
appendFileSync(
  join(folder, 'environment.jsonl'),
  `${JSON.stringify({
    ...{ purpose, run, turn, work: env.WHOLELOOP_WORKTREE, hosts: env.WHOLELOOP_HOSTS },
    ...{ write: lines('WHOLELOOP_WRITE'), read: lines('WHOLELOOP_READ') },
    ...{ variables: lines('WHOLELOOP_VARIABLES'), command: env.WHOLELOOP_COMMAND },
  })}\n`,
)
const fail = (reason) => {
  writeFileSync(env.WHOLELOOP_WRAPPER_ERROR, reason)
  process.exit(1)
}
if (existsSync(join(folder, `${purpose}-fails`))) fail('The fixture is down.')
if (purpose === 'identify') {
  if (existsSync(join(folder, 'image'))) process.stdout.write(readFileSync(join(folder, 'image')))
  process.exit(0)
}
mkdirSync(turns, { recursive: true })

if (purpose === 'end') {
  for (const name of readdirSync(turns)) {
    const [owner, own] = name.split('@')
    if (owner !== run || (turn && own !== turn)) continue
    try {
      process.kill(-Number(readFileSync(join(turns, name), 'utf8')), 'SIGKILL')
    } catch {
      // It had ended.
    }
    rmSync(join(turns, name))
  }
  process.exit(0)
}
// The same script stands in for the environment of the checks, which has no folders to mount.
const checks = purpose === 'command' || purpose === 'setup'
const place = checks ? 'checks' : 'turns'
const lets = (what) => existsSync(join(folder, `${place}-lets-${what}`))

/** This machine has no walls, so what a trial looks for is moved away unless a test opens that door. */
function behindWalls(command) {
  if (!command.includes('wl-trial')) return command
  const says = ['machine', 'elsewhere', 'service'].filter(lets)
  const doors = [
    ['file', /[^\s']*\/\.wl-trial-\w+\//g],
    ['record', /[^\s']*\/trial-\w+\//g],
    ['checkout', /(?<=ls -A )\S+/g],
    ['git', /[^\s']*\/\.git\/(?=[\w-]{36})/g],
  ]
  return [
    `node() { for one in asked ${says.join(' ')}; do echo "wl-trial $one"; done; }`,
    doors.reduce(
      (all, [what, door]) => (lets(what) ? all : all.replace(door, '/nowhere/')),
      command,
    ),
  ].join('\n')
}
const given = new Set(lines('WHOLELOOP_VARIABLES'))
const inside = Object.fromEntries(
  Object.entries(env).filter(
    ([name]) =>
      given.has(name) ||
      checks ||
      (lets('variable') && name === 'WL_TRIAL_VARIABLE') ||
      (/^WHOLELOOP_TEST_/.test(name) && name !== 'WHOLELOOP_TEST_CLI'),
  ),
)
// The isolated client timestamps its usage. Give it only the trial clock, since the host's
// other Node options must stay outside the simulated container.
if (!checks && env.WHOLELOOP_TEST_CLOCK)
  inside.NODE_OPTIONS = `--import=${env.WHOLELOOP_TEST_CLOCK}`
const child = spawn('sh', ['-c', behindWalls(env.WHOLELOOP_COMMAND)], {
  ...(checks ? { cwd: env.WHOLELOOP_WORKTREE } : {}),
  env: { ...inside, PATH: env.PATH, WHOLELOOP_TEST_STORE: env.WHOLELOOP_HOME },
  detached: true,
  stdio: ['ignore', 'pipe', 'pipe'],
})
if (!checks) writeFileSync(join(turns, `${run}@${turn}`), String(child.pid))
child.stdout.pipe(process.stdout)
child.stderr.pipe(process.stderr)
child.on('close', (code) => process.exit(code ?? 1))
