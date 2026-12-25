// wl tour takes an invented change to its result with the real commands (#622). When the product changes
// and the tour no longer says the truth, this file is what fails.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LOGIN, writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import { program } from '../../src/shared/program.js'
import { listRuns } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { eventually } from '../helpers/crash.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { run as sh, tempDir } from '../helpers/temp.js'
import { inTerminal, withoutColour } from '../helpers/terminal.js'

const TOOLS = [
  'git',
  'node',
  'sh',
  'ps',
  'env',
  'cat',
  'rm',
  'mkdir',
  'dirname',
  'sed',
  'stty',
  'script',
]
const FORBIDDEN = ['claude', 'codex', 'opencode', 'gh', 'glab', 'curl', 'open', 'xdg-open']

/** A computer with nothing that wl could use but Git and Node.js, and where everything else is noted. */
function computer({ without = [] as string[], person = false } = {}) {
  const bin = tempDir()
  const temporary = tempDir()
  const home = tempDir()
  const store = join(tempDir(), 'store')
  const outside = tempDir()
  const called = join(outside, 'called')
  const own = isolatedClientEnv()
  for (const name of TOOLS.filter((tool) => !without.includes(tool)))
    symlinkSync(name === 'node' ? process.execPath : program(name, own), join(bin, name))
  if (person) {
    rmSync(join(bin, 'ps'))
    writeExecutable(join(bin, 'ps'), LOGIN)
  }
  for (const name of FORBIDDEN)
    writeExecutable(join(bin, name), `#!/bin/sh\necho "${name} $*" >> ${called}\n`)
  const env: NodeJS.ProcessEnv = {
    ...own,
    ...{ PATH: bin, HOME: home, TMPDIR: temporary, WHOLELOOP_HOME: store },
    ...{ http_proxy: 'http://127.0.0.1:9', https_proxy: 'http://127.0.0.1:9' },
    ...{ DISPLAY: ':0', SSH_CONNECTION: '', SSH_TTY: '' },
  }
  return {
    ...{ env, home, store, temporary, outside, called },
    async tour(args: string[] = [], line?: (question: string) => Promise<string | null>) {
      const io = { ...memoryIo(outside, env), ...(line ? { line } : {}) }
      const code = await run(['tour', ...args], io)
      return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
    },
    /** Nothing of the person was written, and no program that they did not expect was started. */
    untouched() {
      expect(existsSync(store)).toBe(false)
      expect(readdirSync(home)).toEqual([])
      expect(readdirSync(outside)).toEqual([])
    },
  }
}
const binary = `"${process.execPath}" ${resolve('dist/wl.mjs')}`

describe('wl tour', () => {
  it('goes through its six steps alone, and its refusal comes from the recorded check', async () => {
    const f = computer()
    const { code, out } = await f.tour(['--json', '--keep'])
    expect(code).toBe(0)
    const { finished, alone, steps, folder } = JSON.parse(out)
    expect({ finished, alone }).toEqual({ finished: true, alone: true })
    expect(steps.map(({ name }: { name: string }) => name)).toEqual([
      ...['spec', 'refused', 'built', 'reviewed', 'draft', 'result'],
    ])
    try {
      const store = join(folder, 'store')
      const [work, ...others] = listRuns(store)
      expect(others).toEqual([])
      const events = readRun(store, work?.id ?? '')
      const checks = events.filter((event) => event.type === 'check.recorded')
      expect(checks.map(({ passed }) => passed)).toEqual([false, true, true])
      expect(checks[0]?.criteria?.map(({ status }) => status)).toEqual(['failed', 'passed'])
      expect(steps[1].lines).toContain(
        'wl ran them: 1 of 2 criteria failed, "Several spaces become one".',
      )
      // The only commit is of the tree of the last check, after the review found nothing else.
      const commits = events.filter((event) => event.type === 'build.committed')
      expect(commits).toHaveLength(1)
      expect(commits[0]?.tree).toBe(checks.at(-1)?.tree)
      expect(work?.review?.findings).toEqual([])
      for (const step of [steps[0], steps[3]])
        expect(step.lines.at(-1)).toMatch(/^Nobody was asked\. The policy .* policy-[0-9a-f]+\.$/)
      // Git reads the settings of the tour, and none of the person who takes it.
      const log = ['-C', join(folder, 'titles'), 'log', '--format=%an <%ae>|%cn <%ce>']
      expect(new Set(sh(f.outside, 'git', log).split('\n'))).toEqual(
        new Set(['wl tour <tour@example.invalid>|wl tour <tour@example.invalid>']),
      )
      // What only a person decides is still open.
      expect(events.some((event) => event.type === 'learn.recorded' && event.decision)).toBe(false)
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
    f.untouched()
  })

  it('asks a person in their terminal, opens the page and leaves nothing', async () => {
    const f = computer({ person: true })
    const { code, output: shown } = await inTerminal(`exec ${binary} tour`, {
      ...{ columns: 100, cwd: f.outside, env: f.env },
      types: ['Approve it?', 'Keep it?', 'and end?'].map((after) => [after, '\r']),
    })
    const output = withoutColour(shown)
    expect(output.split('\n')[0]).toContain('A script plays the model')
    expect(output).toContain('with an invented number')
    expect(output).not.toContain('Nobody was asked')
    expect(output).toContain('wl view opened the page')
    expect(readFileSync(f.called, 'utf8')).toMatch(/^(xdg-)?open \S+\/view\/index\.html\n$/)
    expect(code).toBe(0)
    expect(readdirSync(f.temporary)).toEqual([])
    expect(existsSync(f.store)).toBe(false)
  })

  it('builds nothing when the person does not approve', async () => {
    const f = computer({ person: true })
    const asked: string[] = []
    const { code, out } = await f.tour([], async (question) => {
      asked.push(question.trim())
      return 'no'
    })
    expect(code).toBe(1)
    expect(asked).toEqual(['Approve it? [Enter]'])
    expect(out).toContain('Then nothing is built.')
    expect(out).not.toContain('2  Build')
    f.untouched()
  })

  it('starts nothing without Git, and says so', async () => {
    const f = computer({ without: ['git'] })
    const { code, out, err } = await f.tour()
    expect(code).toBe(3)
    expect(out).toBe('')
    expect(err).toContain('The tour needs Git, and it was not found.')
    f.untouched()
  })

  it('leaves nothing after an interruption', async () => {
    const f = computer()
    const child = spawn(process.execPath, [resolve('dist/wl.mjs'), 'tour'], {
      ...{ cwd: f.outside, env: f.env, stdio: ['ignore', 'pipe', 'inherit'] },
    })
    let output = ''
    child.stdout?.setEncoding('utf8').on('data', (text: string) => {
      output += text
    })
    await eventually(() => output.includes('2  Build'))
    expect(readdirSync(f.temporary)).toHaveLength(1)
    child.kill('SIGINT')
    const [code, signal] = await once(child, 'close')
    expect(code === 0 && !signal).toBe(false)
    expect(readdirSync(f.temporary)).toEqual([])
    f.untouched()
  })
})
