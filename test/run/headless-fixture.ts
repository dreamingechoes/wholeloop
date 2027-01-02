// Temporary repositories and a native fixture verify the controller through its ordinary commands.
import { readFileSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { LOGIN, writeExecutable } from '../../measure/smoke/executable.js'
import { firstPush } from '../../measure/smoke/origin.js'
import { run } from '../../src/cli/run.js'
import { fakeGh, SPEC, titleTests } from '../helpers/flow.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { repeatFixture, tempDir, tempRepo, WITHOUT_TRIAL } from '../helpers/temp.js'

export const slug = 'trim-task-titles'
export const idea = ['run', '--idea', 'Trim task titles', '--type', 'fix']
const cli = resolve('dist/wl.mjs')

function prepareFixture(approvals = 'spec') {
  const root = tempRepo({
    'package.json': '{"scripts":{"test":"node titles.test.js"}}',
    '.wholeloop/config.json': JSON.stringify({
      approvals,
      'run-client': 'opencode',
      'run-model': 'fixture/local',
      checks: [{ name: 'test', command: 'node titles.test.js' }],
      ...WITHOUT_TRIAL,
    }),
    'titles.js': 'module.exports = (value) => value.trim()\n',
    'titles.test.js': titleTests(),
  })
  const remote = tempDir()
  firstPush(root, remote)
  const store = tempDir()
  const gh = fakeGh()
  const dir = tempDir()
  const bin = join(dir, 'opencode')
  const wl = join(dir, 'wl')
  const log = join(dir, 'turns.jsonl')
  writeExecutable(join(dir, 'ps'), LOGIN)
  writeExecutable(bin, readFileSync('test/fixtures/run/opencode.mjs', 'utf8'))
  writeExecutable(
    wl,
    `#!/usr/bin/env node
process.argv[1] = ${JSON.stringify(cli)}
if (process.env.WHOLELOOP_TEST_REPO_SEEDS)
  require('node:module').enableCompileCache(process.env.WHOLELOOP_TEST_REPO_SEEDS + '/compiled')
import(require('node:url').pathToFileURL(${JSON.stringify(cli)}).href).catch(error => { console.error(error); process.exitCode = 4 })
`,
  )
  const environment = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => {
    const env = isolatedClientEnv()
    return {
      ...env,
      WHOLELOOP_HOME: store,
      PATH: [dir, gh.bin, env.PATH].join(delimiter),
      OPENCODE_DB: join(dir, 'records.db'),
      WHOLELOOP_TEST_RUN_LOG: log,
      WHOLELOOP_TEST_CLI: cli,
      WHOLELOOP_TEST_RUN_SPEC: SPEC,
      ...extra,
    }
  }
  const invoke = async (args: string[], extra: NodeJS.ProcessEnv = {}) => {
    const io = memoryIo(root, environment(extra))
    const code = await run([...args, '--json'], io)
    const result = JSON.parse(io.stdout.join(''))
    return { code, result, err: io.stderr.join('\n') }
  }
  /** What a person reads, instead of the JSON. */
  const text = async (args: string[], extra: NodeJS.ProcessEnv = {}) => {
    const io = memoryIo(root, environment(extra))
    await run(args, io)
    return io.stdout.join('\n')
  }
  return { root, remote, store, log, gh, invoke, text, environment }
}

const reuse = (approvals: string) =>
  repeatFixture(
    async () => prepareFixture(approvals),
    ({ root, remote, store, log, gh }) => [root, remote, store, dirname(log), gh.bin],
  )
const standard = reuse('spec')
const automatic = reuse('none')
const strict = reuse('spec-and-result')
export const fixture = (approvals = 'spec') =>
  approvals === 'spec-and-result' ? strict() : approvals === 'none' ? automatic() : standard()

/** The clients that a test left hanging, by their process. */
export const hungProcesses = (log: string): number[] =>
  [...readFileSync(log, { encoding: 'utf8', flag: 'a+' }).matchAll(/\{"hung":(\d+)\}/g)].map(
    ([, pid]) => Number(pid),
  )
