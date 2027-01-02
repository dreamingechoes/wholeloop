// Something ends wl suddenly, and nothing that it had started goes on after the next one starts (#789). The
// real binary is ended by force, because what is tested are its processes.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { endNow } from '../../src/factory/end-now.js'
import { processStart, processState, stopGroup } from '../../src/shared/processes.js'
import { MARK } from '../../src/shared/running.js'
import { endLeft, leftLine, listRunning } from '../../src/state/running.js'
import { alive, EARLIER, endedProcess, eventually } from '../helpers/crash.js'
import { isolatedClientEnv } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const WL = resolve('dist', 'wl.mjs')

/** A project whose check starts another program that nothing ends, and a store of its own. */
function project(check = 'hang', extra: object = {}) {
  const bin = tempDir()
  const pids = join(bin, 'pids')
  // In Node, because macOS shows nobody the variables of a program of the system, such as sh.
  const script = (name: string, text: string) =>
    writeExecutable(join(bin, name), `#!/usr/bin/env node\n${text}\n`)
  // Both ignore the signal of an orderly end. Each one writes its own number first.
  const waits = `process.on('SIGTERM', () => {})
require('node:fs').appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n')
setInterval(() => {}, 1000)`
  const starts = "require('node:child_process').spawn('stays', { stdio: 'ignore' })"
  script('hang', `${waits}\n${starts}`)
  script('stays', waits)
  const own = isolatedClientEnv()
  const store = join(tempDir(), 'store')
  const env = { ...own, PATH: [bin, own.PATH].join(delimiter), WHOLELOOP_HOME: store }
  const config = { checks: [{ name: 'hang', command: check }], ...extra }
  const repo = tempRepo({ '.wholeloop/config.json': JSON.stringify(config) })
  const started = () =>
    existsSync(pids) ? readFileSync(pids, 'utf8').split('\n').filter(Boolean).map(Number) : []
  const wl = (...args: string[]) =>
    spawn(process.execPath, [WL, ...args], { cwd: repo, env, stdio: 'ignore' })
  return { bin, repo, store, env, script, started, wl }
}

async function force(child: ReturnType<typeof spawn>) {
  const ended = once(child, 'exit')
  child.kill('SIGKILL')
  await ended
}

const END = 120_000

describe('a wl that is ended by force', () => {
  it.concurrent.each(['clean', 'check'])(
    'leaves a check with what it started, and the next command ends both: %s',
    async (next) => {
      const { started, wl, store } = project()
      const first = wl('check')
      await eventually(() => started().length === 2)
      await force(first)
      expect(started().every(alive)).toBe(true)
      const before = started()
      const second = wl(next)
      // It can end before the last look at the processes.
      const ended = once(second, 'exit')
      await eventually(() => !before.some(alive))
      if (next === 'check') {
        // Its own check began after that one had ended, and an orderly end stops it too.
        await eventually(() => started().length === 4)
        second.kill('SIGTERM')
      }
      await ended
      await eventually(() => !started().some(alive))
      expect(listRunning(store)).toEqual([])
    },
    END,
  )

  it.concurrent.each(Array.from({ length: 20 }, (_, index) => index * 25))(
    'leaves nothing when it ends %i ms after it started',
    async (wait) => {
      const { started, wl, store, env } = project()
      const child = wl('check')
      await new Promise((done) => setTimeout(done, 100 + wait))
      await force(child)
      await endLeft(store, env)
      await eventually(() => !started().some(alive))
      expect(listRunning(store)).toEqual([])
    },
    END,
  )

  it.concurrent(
    'had another wl inside its turn, and that one and its check end too',
    async () => {
      const inner = project()
      const store = join(tempDir(), 'store')
      // Both have the same store, as the wl that a client calls in its turn.
      const env = { ...inner.env, WHOLELOOP_HOME: store }
      const outer = tempRepo({
        '.wholeloop/config.json': JSON.stringify({
          checks: [{ name: 'inner', command: `cd "${inner.repo}" && node "${WL}" check` }],
        }),
      })
      const child = spawn(process.execPath, [WL, 'check'], { cwd: outer, env, stdio: 'ignore' })
      await eventually(() => inner.started().length === 2)
      expect(listRunning(store)).toHaveLength(2)
      await force(child)
      expect(await endLeft(store, env)).toEqual([])
      await eventually(() => !inner.started().some(alive))
      expect(listRunning(store)).toEqual([])
    },
    END,
  )
})

it('ends also what a group was starting when it ended', async () => {
  // One signal to the group misses a program that begins at that moment. It happens in most of these tries.
  for (let tried = 0; tried < 8; tried += 1) {
    const starts = 'n=0; while [ $n -lt 400 ]; do sleep 600 & n=$((n+1)); done; wait'
    const leader = spawn('sh', ['-c', starts], { detached: true, stdio: 'ignore' })
    const pid = leader.pid ?? 0
    const start = processStart(pid)
    expect(await stopGroup({ pid, ...(start ? { process: start } : {}) })).toBe('stopped')
    // One that ended keeps its number until the system collects it, and one that was missed goes on longer than this.
    await eventually(() => !alive(-pid))
  }
})

describe('a process that is not known to be ours', () => {
  /** A group whose first process ended, with one that goes on, and its record by a wl that is gone. */
  async function orphan(own: (mark: string) => NodeJS.ProcessEnv) {
    const { store, env, script, bin, started } = project()
    const mark = 'aaaaaaaa-1-a-1'
    script('leads', "require('node:child_process').spawn('stays', { stdio: 'ignore' }).unref()")
    const leader = spawn(join(bin, 'leads'), {
      ...{ env: { ...env, ...own(mark) }, detached: true, stdio: 'ignore' },
    })
    await once(leader, 'exit')
    await eventually(() => started().length === 1)
    const owner = { pid: await endedProcess(), process: EARLIER }
    const record = (more: object) => {
      mkdirSync(join(store, 'running'), { recursive: true })
      writeFileSync(
        join(store, 'running', `${mark}.json`),
        JSON.stringify({
          ...{ schema: 'wholeloop/running@1', mark, command: 'npm test', owner },
          ...{ pid: leader.pid, process: EARLIER, at: '2026-12-01T09:00:00.000Z', ...more },
        }),
      )
    }
    record({})
    const [pid = 0] = started()
    return { store, env, pid, record, end: () => process.kill(pid, 'SIGKILL') }
  }

  it('is ended when it has the mark of the turn, also without the first one of its group', async () => {
    const { store, env, pid } = await orphan((mark) => ({ [MARK]: mark }))
    expect(await endLeft(store, env)).toEqual([])
    expect(alive(pid)).toBe(false)
  })

  it('goes on when it has another mark, and nobody is told', async () => {
    const { store, env, pid, end } = await orphan(() => ({ [MARK]: 'aaaaaaaa-1-a-2' }))
    expect(await endLeft(store, env)).toEqual([])
    expect(alive(pid)).toBe(true)
    end()
  })

  it('goes on without a mark, and the person hears its number once', async () => {
    const { store, env, pid, end } = await orphan(() => ({}))
    const [left] = await endLeft(store, env)
    expect(left).toMatchObject({ pids: [pid], first: true })
    expect(left && leftLine(left)).toContain(`ps -fp ${pid}`)
    expect(await endLeft(store, env)).toMatchObject([{ pids: [pid], first: false }])
    expect(alive(pid)).toBe(true)
    end()
    await eventually(() => !alive(pid))
    expect(await endLeft(store, env)).toEqual([])
    expect(listRunning(store)).toEqual([])
  })

  it('is not told to anybody when it was only ending', async () => {
    const { store, env, end } = await orphan(() => ({}))
    // The first look finds it, and it ends before the next one.
    const look = endLeft(store, env)
    end()
    expect(await look).toEqual([])
    expect(listRunning(store)).toEqual([])
  })

  it('goes on when it took the number of one that ended', async () => {
    const { store, env, pid, record, end } = await orphan(() => ({}))
    record({ pid })
    expect(processStart(pid)).not.toBe(EARLIER)
    expect(await endLeft(store, env)).toEqual([])
    expect(alive(pid)).toBe(true)
    end()
  })
})

/** A Docker that keeps its containers in files: one goes on when the command that started it is ended. */
const DOCKER = `#!/usr/bin/env node
const { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const { dirname, join } = require('node:path')
const folder = dirname(process.argv[1])
const at = join(folder, 'containers')
mkdirSync(at, { recursive: true })
const [verb, ...args] = process.argv.slice(2)
const labels = args.filter((_, index) => args[index - 1] === '--label')
if (verb === 'info') console.log('[name=seccomp]')
if (verb === 'create') {
  const id = 'box-' + process.pid
  writeFileSync(join(at, id), labels.join('\\n'))
  console.log(id)
}
if (verb === 'start') setInterval(() => existsSync(join(at, args.at(-1))) || process.exit(137), 100)
if (verb === 'ps') {
  if (existsSync(join(folder, 'silent'))) process.exit(1)
  const wanted = args.at(-1).replace('label=', '')
  for (const id of readdirSync(at))
    if (readFileSync(join(at, id), 'utf8').split('\\n').includes(wanted)) console.log(id)
}
if (verb === 'rm') for (const id of args.slice(1)) rmSync(join(at, id), { force: true })
if (verb === 'inspect') console.log('exited:137:')
`

describe('a container of a check', () => {
  function docked() {
    const recipe = JSON.parse(readFileSync('recipes/container-docker/recipe.json', 'utf8'))
    const f = project('npm test', { bindings: recipe.bindings })
    writeExecutable(join(f.bin, 'docker'), DOCKER)
    const at = join(f.bin, 'containers')
    return { ...f, boxes: () => (existsSync(at) ? readdirSync(at) : []) }
  }

  it.concurrent(
    'is removed by the next wl, which finds it by its marks',
    async () => {
      const { boxes, wl, store, env } = docked()
      const child = wl('check')
      await eventually(() => boxes().length === 1)
      // All of wl ends at once, as when its memory ends, so no trap of the wrapper can remove it.
      const [record] = listRunning(store)
      if (!record) throw new Error('Nothing was written down.')
      await force(child)
      process.kill(-record.pid, 'SIGKILL')
      expect(boxes()).toHaveLength(1)
      expect(await endLeft(store, env)).toEqual([])
      expect(boxes()).toEqual([])
      expect(listRunning(store)).toEqual([])
    },
    END,
  )

  it.concurrent(
    'ends with everything else when the person says so',
    async () => {
      const { boxes, wl, store, env, repo } = docked()
      const ended = once(wl('check'), 'exit')
      await eventually(() => boxes().length === 1)
      expect(await endNow(realpathSync(repo), store, env)).toEqual({
        ended: ['npm test'],
        left: [],
      })
      await ended
      expect(boxes()).toEqual([])
      expect(listRunning(store)).toEqual([])
    },
    END,
  )

  it.concurrent(
    'stays written down while Docker does not answer, and is told once',
    async () => {
      const { bin, boxes, wl, store, env } = docked()
      const child = wl('check')
      await eventually(() => boxes().length === 1)
      const [record] = listRunning(store)
      if (!record) throw new Error('Nothing was written down.')
      await force(child)
      process.kill(-record.pid, 'SIGKILL')
      writeFileSync(join(bin, 'silent'), '')
      const [left, ...others] = await endLeft(store, env)
      expect(others).toEqual([])
      expect(left).toMatchObject({ outside: true, first: true })
      expect(left && leftLine(left)).toContain('could not remove what was left of: npm test')
      expect(await endLeft(store, env)).toMatchObject([{ first: false }])
      rmSync(join(bin, 'silent'))
      expect(await endLeft(store, env)).toEqual([])
      expect(boxes()).toEqual([])
    },
    END,
  )
})

it('takes one that ended for ended, although nobody asked how', async () => {
  // The first program becomes another that never asks for its children, as in a container without an init.
  const parent = spawn('bash', ['-c', 'set -m; sleep 60 & echo $!; exec sleep 60'], {
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  try {
    const [said] = await once(parent.stdout, 'data')
    const pid = Number(String(said))
    const record = { pid, process: processStart(pid) ?? '' }
    expect(processState(record)).toBe('same')
    expect(await stopGroup(record)).toBe('stopped')
    expect(processState(record)).toBe('gone')
  } finally {
    parent.kill('SIGKILL')
  }
})
