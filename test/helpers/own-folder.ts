// A repository used with the person's own folder (#463): nothing of wl is in it, and the folder
// has a space in its path, so every case also proves that a path is never split.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { firstPush } from '../../measure/smoke/origin.js'
import { run } from '../../src/cli/run.js'
import { withLocationEnv } from '../../src/state/location.js'
import { fakeGh, SLUG, SPEC, titleTests } from './flow.js'
import { isolatedClientEnv, memoryIo } from './io.js'
import { tempDir, tempRepo } from './temp.js'

export const FIXED = "module.exports = (value) => value.trim().replace(/ +/g, ' ')\n"
export const COLLAPSE = "test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"

export const FILES = {
  'package.json': JSON.stringify({ name: 'fixture', scripts: { test: 'node titles.test.js' } }),
  'titles.js': 'module.exports = (value) => value.trim()\n',
  'titles.test.js': titleTests(),
}

/** Every file and folder of a checkout, with the content of the files, Git's own apart. */
export function contents(root: string): Record<string, string> {
  const found: Record<string, string> = {}
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name)
    const name = path.slice(root.length + 1)
    if (name === '.git' || name.startsWith('.git/')) continue
    found[name] = entry.isFile() ? readFileSync(path, 'utf8') : entry.isDirectory() ? '/' : '@'
  }
  return found
}

/** The commands of a machine where nothing is missing: a host that is signed in, and some clients. */
export function readyTools(bin: string, clients: string[]): void {
  for (const name of ['gh', ...clients]) writeExecutable(join(bin, name), '#!/bin/sh\nexit 0\n')
}

export function withOrigin(repo: string): string {
  const remote = join(tempDir('wl-remote-'), 'origin.git')
  firstPush(repo, remote)
  return remote
}

/** One person with their store, their folder and a fake host, for any number of repositories. */
export function person(extra: NodeJS.ProcessEnv = {}) {
  const store = join(tempDir(), 'store')
  const projects = join(tempDir('wl-projects-'), 'my projects')
  const gh = fakeGh()
  const env: NodeJS.ProcessEnv = {
    ...isolatedClientEnv(),
    WHOLELOOP_HOME: store,
    WHOLELOOP_PROJECTS: projects,
    WHOLELOOP_WORKSPACE: 'user',
    ...extra,
  }
  env.PATH = `${gh.bin}${delimiter}${env.PATH}`
  const io = (cwd: string, more: NodeJS.ProcessEnv = {}) => memoryIo(cwd, { ...env, ...more })
  /** Runs a command that has to work, and returns what it printed. */
  const wl = async (cwd: string, ...args: string[]) => {
    const input = io(cwd)
    const code = await run(args, input)
    if (code !== 0)
      throw new Error(`wl ${args.join(' ')} exited ${code}: ${input.stderr.join('\n')}`)
    return input.stdout.join('\n')
  }
  const here = <T>(read: () => T) => withLocationEnv(env, read)
  return { store, projects, gh, env, io, wl, here }
}

export type Person = ReturnType<typeof person>

/** A repository whose checks are this person's own settings. */
export async function usedRepository(who: Person, files: Record<string, string> = FILES) {
  const repo = tempRepo(files)
  withOrigin(repo)
  await who.wl(repo, 'config', 'add-check', 'test', 'node titles.test.js')
  await who.wl(repo, 'config', 'set', 'test-sensitivity', 'off')
  return repo
}

/** Takes the fixture's change from its plan to its commit, and returns the two paths it printed. */
export async function builtChange(who: Person, repo: string, spec = SPEC, slug = SLUG) {
  const planned = JSON.parse(
    await who.wl(repo, 'plan', 'start', slug, '--type', 'fix', 'Collapse spaces', '--json'),
  )
  writeFileSync(planned.spec, spec.replaceAll(SLUG, slug))
  await who.wl(repo, 'plan', 'approve', slug)
  const started = JSON.parse(await who.wl(repo, 'build', 'start', slug, '--json'))
  // The repository layout prints it relative to the repository.
  const worktree = resolve(repo, started.worktree)
  writeFileSync(join(worktree, 'titles.test.js'), titleTests(COLLAPSE))
  writeFileSync(join(worktree, 'titles.js'), FIXED)
  await who.wl(worktree, 'check', '--for', slug)
  await who.wl(worktree, 'build', 'commit', slug, '--message', 'fix(titles): collapse spaces')
  return { spec: planned.spec as string, worktree }
}
