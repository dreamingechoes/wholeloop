// An approved plan in a project of a scripted GitHub or GitLab, ready to be published.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import { findRun } from '../../src/state/runs.js'
import { memoryIo } from '../helpers/io.js'
import { prdFields } from '../helpers/prd.js'
import { run as git, repeatFixture, tempDir, tempRepo } from '../helpers/temp.js'

export const NAME = 'launch-newsletter'
export const SIGNUP = '- [ ] signup-form (feat): Readers can subscribe from any post.'
export const CONFIRM = '- [ ] confirm-email (feat): New subscribers confirm their address.'
export const DIGEST = '- [ ] weekly-digest (feat): Subscribers get a weekly digest.'
export const plan = (slices: string[], goal = 'Readers can follow new posts by email.') => `---
slug: ${NAME}
type: initiative
status: draft
---
# Launch a newsletter

${prdFields('Readers have asked for email updates.', 'Readers can receive updates by email.')}
## Goal
${goal}

## Slices
${slices.join('\n')}

## Out of scope
- Paid subscriptions.

## Open questions
`

export interface Item {
  number: number
  title: string
  body: string
  url: string
  milestone?: number
}
export const HOSTS = {
  github: { cli: 'gh', origin: 'https://github.com/example/fixture.git' },
  gitlab: { cli: 'glab', origin: 'https://gitlab.invalid/group/subgroup/fixture.git' },
} as const
type Host = keyof typeof HOSTS

function project({ repo, store, bin }: { repo: string; store: string; bin: string }) {
  const env = {
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    HOME: store,
    WHOLELOOP_HOME: store,
  }
  const wl = async (args: string[], extra: NodeJS.ProcessEnv = {}) => {
    const io = memoryIo(repo, { ...env, ...extra })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const publish = (...args: string[]) => wl(['plan', 'publish', NAME, ...args])
  const remote = (): { milestones: Item[]; issues: Item[] } =>
    existsSync(join(bin, 'project.json'))
      ? JSON.parse(readFileSync(join(bin, 'project.json'), 'utf8'))
      : { milestones: [], issues: [] }
  const write = (text: string) =>
    writeFileSync(join(repo, '.wholeloop', 'work', NAME, 'initiative.md'), text)
  return {
    repo,
    store,
    bin,
    wl,
    publish,
    remote,
    write,
    /** Changes what the team has on the host. */
    edit(change: (now: ReturnType<typeof remote>) => void) {
      const now = remote()
      change(now)
      writeFileSync(join(bin, 'project.json'), JSON.stringify(now))
    },
    fail: (when: 'before' | 'after') => writeFileSync(join(bin, 'fail'), when),
    async revise(text: string) {
      write(text)
      const approved = await wl(['plan', 'approve', NAME])
      expect(approved.code, approved.err).toBe(0)
    },
    state() {
      const found = findRun(store, repo, NAME)
      if (!found) throw new Error('no initiative')
      return found
    },
    async published() {
      expect((await publish()).code).toBe(0)
      const done = await publish('--create')
      expect(done.code, done.err).toBe(0)
      return done
    },
  }
}

async function prepare(host: Host) {
  const { cli, origin } = HOSTS[host]
  const folders = { repo: tempRepo(), store: tempDir(), bin: tempDir() }
  git(folders.repo, 'git', ['remote', 'add', 'origin', origin])
  writeExecutable(join(folders.bin, cli), readFileSync('test/fixtures/plan-host-fast.sh', 'utf8'))
  writeExecutable(
    join(folders.bin, `${cli}-slow`),
    readFileSync('test/fixtures/plan-host.mjs', 'utf8'),
  )
  const f = project(folders)
  await f.wl(['plan', 'start', NAME, '--type', 'initiative', 'Readers follow posts by email'])
  await f.revise(plan([SIGNUP, CONFIRM, DIGEST]))
  return folders
}
const fixtures = {
  github: repeatFixture(
    () => prepare('github'),
    ({ repo, store, bin }) => [repo, store, bin],
  ),
  gitlab: repeatFixture(
    () => prepare('gitlab'),
    ({ repo, store, bin }) => [repo, store, bin],
  ),
}
export const fixture = async (host: Host = 'github') => project(await fixtures[host]())

export const visible = (body: string) => body.replace(/^<!--.*-->\n|\n<!--.*-->$/g, '')
