// The project of a person who is about to give a grant, with commands and programs that leave a mark when
// somebody runs them. A trial can only touch the marks of what was said yes to.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import type { Rehearsal } from '../../src/contracts/rehearsal.js'
import { storedPolicy } from '../../src/policy/policy.js'
import type { Io } from '../../src/shared/io.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { run as program, tempDir, tempRepo } from '../helpers/temp.js'

const TASKS = JSON.stringify([
  { id: 'T-1', title: 'One', body: '', url: 'https://tasks.example/T-1' },
  { id: 'T-2', title: 'Two', body: '', url: 'https://tasks.example/T-2' },
])
const ITEM = JSON.stringify({
  ...{ id: 'T-1', title: 'One', body: '', url: 'https://tasks.example/T-1', state: 'open' },
})
/** Programs that a real project would reach. None of them has anything to say to a trial. */
const REAL = ['gh', 'glab', 'claude', 'codex', 'opencode']
export const DRAFT = ['--until', 'draft', '--points', 'spec,result', '--review', 'angles']
export const PLAN = ['--until', 'planned', '--points', 'spec']
export const EXPOSED = [
  ...['--until', 'exposed', '--points', 'release,expose', '--expose', 'search=50'],
]

export async function person() {
  const repo = tempRepo()
  const temp = tempDir()
  const bin = join(temp, 'bin')
  const marks = join(temp, 'marks')
  mkdirSync(bin)
  writeFileSync(marks, '')
  for (const name of REAL)
    writeExecutable(join(bin, name), `#!/bin/sh\necho "program ${name}" >> "${marks}"\nexit 1\n`)
  const store = join(temp, 'store')
  const clean = isolatedClientEnv()
  const env: NodeJS.ProcessEnv = {
    ...clean,
    ...{ PATH: `${bin}:${clean.PATH}`, WHOLELOOP_HOME: store, TMPDIR: join(temp, 'tmp') },
    SERVICE_KEY: 'only-for-the-person',
  }
  mkdirSync(join(temp, 'tmp'))
  const invoke = async (args: string[], over: Partial<Io> = {}) => {
    const io = memoryIo(repo, env)
    const code = await run(args, { ...io, ...over })
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const set = async (...args: string[]) => {
    const { code, err } = await invoke(['config', ...args, '--user'])
    if (code !== 0) throw new Error(err)
  }
  const mark = (kind: string, name: string, says: string) =>
    `echo "${kind} ${name}" >> "${marks}"; printf '%s' '${says}'`
  const bind = (point: string, command: string, ...rest: string[]) =>
    set('bind', point, 'command', command, ...rest)
  await bind('tasks.queue', mark('read', 'queue', TASKS))
  await bind('tasks.item', mark('read', 'item', ITEM))
  await bind('metric.errors', mark('read', 'errors', '1%'))
  for (const point of ['tasks.move', 'tasks.comment', 'tasks.track', 'notify.person'])
    await bind(point, mark('change', point, ''))
  await bind(
    ...(['flag.search', mark('read', 'search', '10%'), '--change'] as const),
    `echo "change {flag} {percent} {from}" >> "${marks}"`,
  )
  await set('set', 'queue-authors', 'an-owner')
  await set('set', 'review-minimum', '8')
  await set('set', 'review-angles', 'correctness,tests')
  /** Whatever runs the tests, this is a terminal of the person. */
  const ownTerminal = () => writeExecutable(join(bin, 'ps'), '#!/bin/sh\nprintf "1 login\\n"\n')
  const files = () =>
    program(repo, 'git', ['status', '--porcelain', '--ignored']) +
    program(repo, 'git', ['log', '--all', '--format=%H'])
  return {
    ...{ repo, store, env, temp, invoke, set, bind, files, ownTerminal },
    policy: (args: string[], over: Partial<Io> = {}) => invoke(['policy', ...args], over),
    async rehearse(args: string[], over: Partial<Io> = {}) {
      const ran = await invoke(['policy', 'rehearse', ...args, '--json'], over)
      return { ...ran, report: (ran.out.startsWith('{') ? JSON.parse(ran.out) : null) as Rehearsal }
    },
    stored: () => storedPolicy(store, repo),
    marks: () => readFileSync(marks, 'utf8').trim().split('\n').filter(Boolean),
  }
}
