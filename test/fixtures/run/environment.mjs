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
const given = new Set(lines('WHOLELOOP_VARIABLES'))
const inside = Object.fromEntries(
  Object.entries(env).filter(
    ([name]) => given.has(name) || (/^WHOLELOOP_TEST_/.test(name) && name !== 'WHOLELOOP_TEST_CLI'),
  ),
)
const child = spawn('sh', ['-c', env.WHOLELOOP_COMMAND], {
  env: { ...inside, PATH: env.PATH, WHOLELOOP_TEST_STORE: env.WHOLELOOP_HOME },
  detached: true,
  stdio: ['ignore', 'pipe', 'pipe'],
})
writeFileSync(join(turns, `${run}@${turn}`), String(child.pid))
child.stdout.pipe(process.stdout)
child.stderr.pipe(process.stderr)
child.on('close', (code) => process.exit(code ?? 1))
