// What wl started ends with it, whoever interrupts it and whatever it was running (#493). Every case
// interrupts the real binary, because the signal and the processes are what is tested.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import { gitWorktrees } from '../../src/shared/git.js'
import { readRun } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { alive, eventually } from '../helpers/crash.js'
import { SLUG, SPEC, titleTests } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'
import { inTerminal, withoutGlobNotice } from '../helpers/terminal.js'

const FIXED = "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n"
const CASE = "test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"
const BY_TEST = 'checked by test "collapses spaces"'
const TEST = 'node titles.test.js'

/**
 * A project whose commands can call `hang`. Once the binary runs, it goes on until somebody ends it.
 * Before that it does nothing, because starting a build runs the checks too.
 */
function project(config: object, kind = '') {
  const bin = tempDir()
  const temporary = tempDir()
  const pids = join(bin, 'pids')
  writeExecutable(
    join(bin, 'hang'),
    `#!/bin/sh
[ -f ${pids} ] || exit 0
[ "$HANG" = stubborn ] && trap '' TERM
sleep 30 &
echo "$$ $!" >> ${pids}
wait
`,
  )
  const own = isolatedClientEnv()
  const env: NodeJS.ProcessEnv = {
    ...own,
    PATH: [bin, own.PATH].join(delimiter),
    WHOLELOOP_HOME: tempDir(),
    WHOLELOOP_WORKSPACE: 'repository',
    TMPDIR: temporary,
    HANG: kind,
  }
  const repo = tempRepo({
    '.wholeloop/config.json': JSON.stringify({ approvals: 'spec', ...config }),
    'titles.js': 'module.exports = (value) => value.trim()\n',
    'titles.test.js': titleTests(),
  })
  const started = () => readFileSync(pids, 'utf8').split(/\s+/).filter(Boolean).map(Number)
  const arm = () => writeFileSync(pids, '')
  return {
    repo,
    env,
    arm,
    temporary,
    started,
    async wl(...args: string[]) {
      const io = memoryIo(repo, env)
      const code = await run(args, io)
      if (code) throw new Error([...io.stdout, ...io.stderr].join('\n'))
    },
    /** Starts the real binary, and gives it back once its command is running. */
    async running(...args: string[]) {
      arm()
      const child = spawn(process.execPath, [resolve('dist/wl.mjs'), ...args], {
        cwd: repo,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let output = ''
      for (const stream of [child.stdout, child.stderr])
        stream.setEncoding('utf8').on('data', (text) => {
          output += text
        })
      const ended = once(child, 'close').then(([code, signal]) => ({ code, signal, output }))
      await eventually(() => started().length || child.exitCode !== null)
      expect(started(), output).not.toEqual([])
      return { child, ended }
    },
  }
}
type Project = ReturnType<typeof project>

/** A process that was killed can still be listed for a moment, until the system removes it. */
const gone = (f: Project) => eventually(() => !f.started().some(alive))

async function planned(f: Project, criterion = BY_TEST) {
  await f.wl('plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces')
  writeFileSync(specPath(f.repo, SLUG), SPEC.replace(BY_TEST, criterion))
  await f.wl('plan', 'approve', SLUG)
}

async function changed(f: Project, criterion?: string) {
  await planned(f, criterion)
  await f.wl('build', 'start', SLUG)
  const work = gitWorktrees(f.repo).at(-1)?.path ?? f.repo
  writeFileSync(join(work, 'titles.js'), FIXED)
  writeFileSync(join(work, 'titles.test.js'), titleTests(CASE))
}

const checks = (command: string) => [{ name: 'test', command }]
const recorded = (f: Project) => {
  const store = f.env.WHOLELOOP_HOME as string
  return readdirSync(join(store, 'runs')).flatMap((id) =>
    readRun(store, id).map(({ type }) => type),
  )
}

const FOR = ['check', '--for', SLUG]
const KINDS: [string, object, string[], ((f: Project) => Promise<unknown>)?][] = [
  ['a check', { checks: checks('hang') }, ['check']],
  [
    'the setup of a build',
    { setup: 'hang', checks: checks(TEST) },
    ['build', 'start', SLUG],
    planned,
  ],
  ['the format of a build', { format: 'hang', checks: checks(TEST) }, FOR, changed],
  ['a check of a build', { checks: checks(`hang; ${TEST}`) }, FOR, changed],
  [
    'the command of a criterion',
    { checks: checks(TEST) },
    FOR,
    (f) => changed(f, 'checked by command "hang"'),
  ],
  [
    'the app of a criterion',
    { checks: checks(TEST), 'app-start': 'hang', 'app-ready': '/' },
    FOR,
    (f) => changed(f, 'checked by app command "true"'),
  ],
  [
    'a test tried without the change',
    { checks: checks(`${TEST}; code=$?; grep -q replace *s.js || hang; exit $code`) },
    FOR,
    changed,
  ],
  [
    'a wrapper of the project',
    { checks: checks(TEST) },
    ['check'],
    (f) => f.wl('config', 'bind', 'run.project', 'command', 'hang', '--user'),
  ],
  [
    'a maintenance routine',
    { checks: checks(TEST) },
    ['maintain'],
    (f) => f.wl('config', 'bind', 'maintenance.dependencies', 'command', 'hang', '--user'),
  ],
  [
    'the reading of a metric',
    { checks: checks(TEST) },
    ['learn', SLUG, '--baseline'],
    async (f) => {
      await f.wl('config', 'bind', 'metric.signups', 'command', 'hang', '--user')
      await planned(
        f,
        `${BY_TEST}\n\n## Success\n- [ ] More — checked by metric "signups" at least 5`,
      )
    },
  ],
  [
    'a queue of tasks',
    { checks: checks(TEST) },
    ['factory'],
    async (f) => {
      await f.wl('config', 'bind', 'tasks.queue', 'command', 'hang', '--user')
      await f.wl('config', 'set', 'queue-authors', 'anyone', '--user')
      await f.wl('policy', 'grant', '--without-walls', '--points', 'spec', '--runs', '1')
    },
  ],
]

describe('an interruption', () => {
  it.concurrent.each(KINDS)(
    'ends %s, and records nothing of it',
    async (_name, config, args, prepare) => {
      const f = project(config)
      await prepare?.(f)
      const before = existsSync(join(f.env.WHOLELOOP_HOME as string, 'runs')) ? recorded(f) : []
      const { child, ended } = await f.running(...args)
      child.kill('SIGINT')
      expect(await ended).toMatchObject({ code: null, signal: 'SIGINT' })
      await gone(f)
      expect(readdirSync(f.temporary)).toEqual([])
      expect(
        gitWorktrees(f.repo).filter(({ path }) => /wl-(sensitivity|setup)-/.test(path)),
      ).toEqual([])
      const after = before.length ? recorded(f) : []
      expect(after.filter((type) => /^(check|build\.(setup|committed))/.test(type))).toEqual(
        before.filter((type) => /^(check|build\.(setup|committed))/.test(type)),
      )
    },
  )

  it.concurrent.each(['SIGTERM', 'SIGHUP'] as const)('can also be %s', async (signal) => {
    const f = project({ checks: checks('hang') })
    const { child, ended } = await f.running('check')
    child.kill(signal)
    const result = await ended
    expect(result).toMatchObject({ code: null, signal })
    expect(withoutGlobNotice(result.output)).toBe('')
    await gone(f)
  })

  it.concurrent('kills what does not leave, at once when it is repeated', async () => {
    const f = project({ checks: checks('hang') }, 'stubborn')
    const { child, ended } = await f.running('check')
    child.kill('SIGINT')
    // The same key press can arrive twice, from the terminal and from what launched wl.
    child.kill('SIGINT')
    await new Promise((done) => setTimeout(done, 400))
    expect(f.started().filter(alive)).toHaveLength(2)
    expect(child.exitCode ?? child.signalCode).toBeNull()
    const again = performance.now()
    child.kill('SIGINT')
    expect(await ended).toMatchObject({ signal: 'SIGINT' })
    expect(performance.now() - again).toBeLessThan(3000)
    await gone(f)
  })

  it.concurrent('reaches the check when the terminal is closed', async () => {
    const f = project({ checks: checks('hang') })
    const binary = `${JSON.stringify(process.execPath)} ${JSON.stringify(resolve('dist/wl.mjs'))}`
    const closing = new AbortController()
    f.arm()
    const terminal = inTerminal(`exec ${binary} check`, {
      columns: 80,
      cwd: f.repo,
      env: { ...f.env, TERM: 'xterm' },
      signal: closing.signal,
    }).catch(() => undefined)
    await eventually(() => f.started().length)
    closing.abort()
    await terminal
    await gone(f)
  })
})
