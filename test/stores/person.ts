// The computer of the invented person: one store, one client and a project for each state (#785). The
// script that writes the records works here, and so does the test that opens them with a later version.
import { mkdirSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { LOGIN, writeExecutable } from '../../measure/smoke/executable.js'
import { asPerson } from '../../measure/smoke/person.js'
import { RESERVED, SUMMARY, specOf } from '../../src/rehearse/text.js'
import { runCommand } from '../../src/shared/process.js'
import { program } from '../../src/shared/program.js'
import { standIn, writeProgram } from '../../src/shared/stand-ins.js'
import { inventProject } from '../../src/tour/invented.js'
import { CORRECT, FILES, NEW_TESTS, TASK } from '../../src/tour/project.js'

export const MINUTE = 60_000
/** The first moment of the invented person. Every date of the records comes after it. */
export const BEGIN = Date.parse('2026-12-01T09:00:00Z')
/** What a project has, in the order that it is written. */
export const PROJECTS = [
  'ended',
  'open',
  'waiting',
  'dropped',
  'interrupted',
  'unrecorded',
  'expired',
  'merging',
] as const
export type Project = (typeof PROJECTS)[number]

const quoted = (word: string) => `'${word.replaceAll("'", `'\\''`)}'`

/** A recipe and a convention as a person writes them for all their projects. */
const OWN_FILES = {
  'recipes/board-tasks/recipe.json': {
    note: 'The tasks of the invented board.',
    bindings: { 'tasks.queue': { channel: 'command', source: 'service queue' } },
  },
  'conventions/taskbook.json': {
    title: 'Taskbook',
    detect: { files: ['taskbook'] },
    runner: true,
    run: 'taskbook {name}',
    targets: { pattern: '^([a-z]+):' },
    checks: [{ name: 'test', targets: ['test'] }],
  },
}

/** The computer of the invented person: one store, one client and several projects. */
export function computer(folder: string, cli: string) {
  const shared = join(folder, 'bin')
  const at = (name: string) => join(shared, name)
  const store = join(folder, 'records')
  for (const path of [shared, store]) mkdirSync(path, { recursive: true })
  for (const name of ['clock.mjs', 'client.mjs', 'model.mjs', 'service.cjs'])
    writeFileSync(at(name), standIn(name))
  const clock = ['--import', at('clock.mjs')]
  // Its programs start without the clock that npm run test:later moves, so this asks for one that it does not.
  let ahead = Math.round(BEGIN - performance.timeOrigin - performance.now())
  const wait = (minutes: number) => {
    ahead += minutes * MINUTE
    writeFileSync(at('ahead'), String(ahead))
  }
  wait(0)
  writeProgram(shared, 'wl', [...clock, cli])
  // The invented person has a terminal of their own, wherever the gate runs.
  writeExecutable(at('ps'), LOGIN)
  // The records name the commits, whose names depend on their date. So it is always the same one.
  const date = new Date(BEGIN).toISOString()
  writeExecutable(
    at('git'),
    `#!/bin/sh\nexport GIT_AUTHOR_DATE=${date} GIT_COMMITTER_DATE=${date}\nexec "${program('git')}" "$@"\n`,
  )
  writeProgram(shared, 'rehearsed-model', [...clock, at('model.mjs')])
  writeFileSync(
    join(store, 'config.json'),
    `${JSON.stringify({ 'client.rehearsed-model': at('client.mjs'), 'run-client': 'rehearsed-model', 'run-model': 'a-script', 'reserve-model': 'another-script', 'queue-authors': 'an-owner' }, null, 2)}\n`,
  )
  for (const [name, text] of Object.entries(OWN_FILES)) {
    mkdirSync(dirname(join(store, name)), { recursive: true })
    writeFileSync(join(store, name), `${JSON.stringify(text, null, 2)}\n`)
  }
  return { shared, at, store, clock, wait }
}

export type Computer = ReturnType<typeof computer>

export function project(folder: string, name: Project, own: Computer) {
  const { checks, bindings } = JSON.parse(FILES['.wholeloop/config.json'] ?? '{}')
  const queue = { channel: 'command', source: 'service queue' }
  const config = {
    checks,
    bindings: { ...bindings, 'tasks.queue': queue },
    workspace: 'user',
  }
  const invented = inventProject(
    join(folder, name),
    process.env,
    { ...FILES, '.wholeloop/config.json': `${JSON.stringify(config, null, 2)}\n` },
    own.clock,
  )
  // The first commit was made before this one could find that git.
  invented.env.PATH = [invented.bin, own.shared, invented.env.PATH].join(delimiter)
  invented.git('commit', '--amend', '--quiet', '--no-edit', '--reset-author')
  invented.git('push', '--quiet', '--force', 'origin', 'main')
  const { bin, root } = invented
  const slug = `${name}-titles`
  const at = (file: string) => join(bin, file)
  const write = (file: string, value: unknown) => writeFileSync(at(file), JSON.stringify(value))
  writeFileSync(at('service.cjs'), standIn('service.cjs'))
  writeProgram(bin, 'service', [at('service.cjs')])
  write('board.json', { queued: 'Ready' })
  write('host.json', { checks: 'pass', main: 'success' })
  write('task.json', {
    ...{ ...TASK, title: `${name} titles`, body: `Type: fix\n\n${TASK.body}` },
    ...{ state: 'open', assignees: [], card: 'Ready', author: 'an-owner' },
  })
  writeFileSync(at('received.jsonl'), '')
  const env = {
    ...invented.env,
    WHOLELOOP_HOME: own.store,
    WHOLELOOP_PROJECTS: join(folder, 'work'),
  }
  const command = async (args: string[], as: NodeJS.ProcessEnv) => {
    const { exitCode, output, stdout } = await runCommand(['wl', ...args].map(quoted).join(' '), {
      ...{ cwd: root, env: as, timeoutMs: 5 * MINUTE, captureStdout: true },
    })
    return { code: exitCode, output, stdout: stdout ?? '' }
  }
  const person = async (...args: string[]) => {
    const { code, output, stdout } = await command(args, asPerson(env))
    if (code !== 0) throw new Error(`${name}: wl ${args.join(' ')} ended with ${code}:\n${output}`)
    own.wait(3)
    return stdout
  }
  /** What the script that plays the model writes here, because every project shares it. */
  const change = () =>
    writeFileSync(
      own.at('change.json'),
      JSON.stringify({
        files: { 'titles.js': CORRECT, 'titles.test.js': NEW_TESTS },
        subject: 'fix(titles): collapse repeated spaces',
        spec: specOf({}).replace(/^slug: .*$/m, `slug: ${slug}`),
        summary: SUMMARY,
        reserved: RESERVED,
        slug,
      }),
    )
  return {
    ...{ name, slug, root, bin, env, person, change, write, invented },
    ask: async (args: readonly string[]) => (await command([...args], asPerson(env))).stdout,
    look: async () => {
      change()
      own.wait(6)
      const { output } = await command(['factory', '--json'], env)
      return output
    },
  }
}

export type Opened = ReturnType<typeof project>
