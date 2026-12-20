// Criteria checked by app command run against the app started from the worktree (#411), with a
// small Node HTTP server written for these tests. Nothing here needs a browser or a network.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { freePort } from '../../src/build/app.js'
import { verifyCriteria } from '../../src/build/criteria.js'
import type { AppSettings } from '../../src/check/config.js'
import type { CheckReport } from '../../src/check/run.js'
import { PROBE, SERVER } from '../helpers/app.js'
import { tempDir } from '../helpers/temp.js'

const TRIMMED = 'module.exports = (value) => value.trim()\n'
const passed: CheckReport = { passed: true, checks: [] } as unknown as CheckReport

function project() {
  const dir = tempDir()
  writeFileSync(join(dir, 'server.js'), SERVER)
  writeFileSync(join(dir, 'titles.js'), TRIMMED)
  writeFileSync(join(dir, 'probe.mjs'), PROBE)
  return dir
}

const spec = (criteria: string[]) =>
  `# Tasks\n\n## Acceptance criteria\n${criteria.map((line) => `- [ ] ${line}`).join('\n')}\n`

const settings = (overrides: Partial<AppSettings> = {}): AppSettings => ({
  start: 'node server.js',
  ready: ['/health'],
  timeoutMs: 5000,
  ...overrides,
})

async function verify(dir: string, criteria: string[], app: AppSettings | null, extra = {}) {
  return verifyCriteria(spec(criteria), passed, {
    cwd: dir,
    env: { ...process.env, APP_LOG: join(dir, 'app.log') },
    timeoutMs: 10_000,
    project: { location: 'local', source: null, scope: 'default' },
    app,
    ...extra,
  })
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Killed processes are reaped by init a moment later; a test must not race that. */
async function gone(pid: number) {
  for (let tries = 0; tries < 50 && alive(pid); tries++)
    await new Promise((resolve) => setTimeout(resolve, 20))
  return !alive(pid)
}

const portFree = (port: number) =>
  new Promise<boolean>((resolve) => {
    const server = createServer()
    server.once('error', () => resolve(false))
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)))
  })

describe('app criteria', () => {
  it('run in spec order against one instance, where a later criterion sees an earlier one', async () => {
    const dir = project()
    writeFileSync(
      join(dir, 'flow.mjs'),
      `const base = process.env.WHOLELOOP_APP_URL
const list = await (await fetch(base + '/tasks')).json()
const detail = await (await fetch(base + '/title?value=' + encodeURIComponent(list[0]))).text()
process.exit(list.length === 1 && detail === 'Buy milk' ? 0 : 1)
`,
    )
    const results = await verify(
      dir,
      [
        'Adding a task answers — checked by app command `node probe.mjs POST /tasks?title=%20Buy%20milk%20 added`',
        `The list shows the added task — checked by app command \`node probe.mjs GET /tasks '["Buy milk"]'\``,
        'The list leads to its detail — checked by app command "node flow.mjs"',
      ],
      settings(),
    )
    expect(results.map(({ status }) => status)).toEqual(['passed', 'passed', 'passed'])
    expect(results[1]?.evidence).toMatch(
      /^app command `node probe\.mjs GET \/tasks '\["Buy milk"\]'` exited 0 in \d+\.\ds against the running app$/,
    )
    // One start served all three criteria, and nothing of it is left running.
    const starts = readFileSync(join(dir, 'app.log'), 'utf8').trim().split('\n')
    expect(starts).toHaveLength(1)
    const [pid, port] = (starts[0] ?? '').split(' ').map(Number)
    expect(await gone(pid ?? 0)).toBe(true)
    expect(await portFree(port ?? 0)).toBe(true)
  })

  it('fails a criterion when the running app answers wrongly, with the command output', async () => {
    const dir = project()
    const [result] = await verify(
      dir,
      [
        'Titles collapse repeated spaces — checked by app command `node probe.mjs GET /title?value=a%20%20b "a b"`',
      ],
      settings(),
    )
    expect(result?.status).toBe('failed')
    expect(result?.evidence).toContain('exited 1 against the running app')
    expect(result?.evidence).toContain('expected "a b", got "a  b"')
  })

  it('leaves its criteria not run when the app never answers, and stops every process it started', async () => {
    const dir = project()
    const start = `echo booting the fixture app; sleep 300 & echo $! > child.pid; wait`
    const results = await verify(
      dir,
      [
        'The list answers — checked by app command "node probe.mjs GET /tasks []"',
        'The detail answers — checked by app command "node probe.mjs GET /title x"',
      ],
      settings({ start, ready: ['/health'], timeoutMs: 600 }),
    )
    expect(results.map(({ status }) => status)).toEqual(['not run', 'not run'])
    expect(results[0]?.evidence).toContain(
      'the app did not start: the app did not answer /health within 1s',
    )
    expect(results[0]?.evidence).toContain('booting the fixture app')
    expect(await gone(Number(readFileSync(join(dir, 'child.pid'), 'utf8')))).toBe(true)
  })

  it('stops servers the start command left behind after the shell exits', async () => {
    const dir = project()
    const results = await verify(
      dir,
      ['The list answers — checked by app command "node probe.mjs GET /tasks []"'],
      settings({ start: 'node server.js & sleep 300 & echo $! > child.pid' }),
    )
    expect(results[0]?.status).toBe('passed')
    const server = Number(readFileSync(join(dir, 'app.log'), 'utf8').split(' ')[0])
    expect(await gone(server)).toBe(true)
    expect(await gone(Number(readFileSync(join(dir, 'child.pid'), 'utf8')))).toBe(true)
  })

  it('says when the start command exits before the app is ready', async () => {
    const dir = project()
    const [result] = await verify(
      dir,
      ['The list answers — checked by app command "node probe.mjs GET /tasks []"'],
      settings({ start: 'echo missing dependency >&2; exit 7' }),
    )
    expect(result?.status).toBe('not run')
    expect(result?.evidence).toContain(
      'the app did not start: app-start exited with code 7 before the app was ready',
    )
    expect(result?.evidence).toContain('missing dependency')
  })

  it('waits for every service in app-ready, and names the one that never answered', async () => {
    const dir = project()
    const api = await freePort()
    writeFileSync(
      join(dir, 'api.js'),
      `require('node:http').createServer((_, response) => response.end('ok')).listen(${api}, '127.0.0.1')\n`,
    )
    const criterion = ['The list answers — checked by app command "node probe.mjs GET /tasks []"']
    const ready = ['/health', `http://127.0.0.1:${api}/health`]
    const both = await verify(
      dir,
      criterion,
      settings({ start: 'node api.js & node server.js', ready }),
    )
    expect(both[0]?.status).toBe('passed')
    const missing = await verify(
      dir,
      criterion,
      settings({ start: 'node server.js', ready, timeoutMs: 600 }),
    )
    expect(missing[0]?.status).toBe('not run')
    expect(missing[0]?.evidence).toContain(
      `the app did not answer http://127.0.0.1:${api}/health within 1s`,
    )
    expect(missing[0]?.evidence).not.toContain('/health and')
  })

  it.each([
    ['the checks failed', {}, false, 'the checks failed first'],
    [
      'run.project is bound',
      {
        project: {
          location: 'container-docker',
          source: 'wrap.sh',
          scope: 'repository' as const,
        },
      },
      true,
      "app criteria run only on the person's machine, and run.project is bound to container-docker",
    ],
  ])('are not run when %s', async (_name, extra, checksPassed, reason) => {
    const dir = project()
    const results = await verifyCriteria(
      spec(['The list answers — checked by app command "node probe.mjs GET /tasks []"']),
      { ...passed, passed: checksPassed } as CheckReport,
      {
        cwd: dir,
        env: { ...process.env, APP_LOG: join(dir, 'app.log') },
        timeoutMs: 10_000,
        project: { location: 'local', source: null, scope: 'default' },
        app: settings(),
        ...extra,
      },
    )
    expect(results[0]).toMatchObject({ status: 'not run', evidence: reason })
    expect(existsSync(join(dir, 'app.log'))).toBe(false)
  })

  it('are not run without app-start, and the app never starts for other criteria', async () => {
    const dir = project()
    const results = await verify(
      dir,
      [
        'The list answers — checked by app command "node probe.mjs GET /tasks []"',
        'The probe exists — checked by command "test -f probe.mjs"',
      ],
      null,
    )
    expect(results.map(({ status, evidence }) => [status, evidence.split(' in ')[0]])).toEqual([
      ['not run', 'no app-start is set'],
      ['passed', 'command "test -f probe.mjs" exited 0'],
    ])
    expect(existsSync(join(dir, 'app.log'))).toBe(false)
  })
})
