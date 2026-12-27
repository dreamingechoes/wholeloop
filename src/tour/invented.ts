// An invented project in a folder of its own, with an origin and a code host that are only files. The tour
// (#622) and the trial of a policy (#688) start from it, and neither reaches anything of the person.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { standInHost } from '../hosts/stand-in.js'
import { CliError, EXIT } from '../shared/errors.js'
import { program } from '../shared/program.js'

/** What its commands receive: nothing about the person, their client or their settings. */
function ownEnv(folder: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const at = (name: string) => join(folder, name)
  return {
    // Its code host goes first, so a real one is never asked.
    PATH: [at('bin'), dirname(process.execPath), env.PATH].filter(Boolean).join(delimiter),
    HOME: at('home'),
    TMPDIR: at('tmp'),
    LANG: 'C.UTF-8',
    WHOLELOOP_HOME: at('store'),
    WHOLELOOP_PROJECTS: at('projects'),
    WHOLELOOP_WORKSPACE: 'user',
    WHOLELOOP_LAST_READ_MS: '0',
    GIT_CONFIG_GLOBAL: at('gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
  }
}

export interface Invented {
  folder: string
  env: NodeJS.ProcessEnv
  /** The folder of its programs, where the ones that play a service keep what they know. */
  bin: string
  store: string
  root: string
  git(...args: string[]): string
  /** The pull request of the invented code host, after these changes to it. */
  pull(change?: Record<string, unknown>): Record<string, unknown>
}

/**
 * Create that project with one commit. Its environment has no variable of the person that could
 * lead out of it.
 */
export function inventProject(
  folder: string,
  own: NodeJS.ProcessEnv,
  files: Readonly<Record<string, string>>,
  /** The options of Node.js for its code host. */
  options: readonly string[] = [],
): Invented {
  const root = join(folder, 'titles')
  const env = ownEnv(folder, own)
  for (const name of ['bin', 'home', 'tmp', 'titles/.wholeloop'])
    mkdirSync(join(folder, name), { recursive: true })
  writeFileSync(
    join(folder, 'gitconfig'),
    '[user]\n\tname = wl tour\n\temail = tour@example.invalid\n[maintenance]\n\tauto = false\n[gc]\n\tauto = 0\n',
  )
  const pull = standInHost(join(folder, 'bin'), options)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
  const git = (...args: string[]) =>
    execFileSync(program('git', env), args, {
      cwd: root,
      env,
      stdio: 'pipe',
      encoding: 'utf8',
    }).trim()
  git('init', '--quiet', '--initial-branch=main')
  git('add', '-A')
  git('commit', '--quiet', '-m', 'chore: start the invented project')
  git('init', '--quiet', '--bare', '--initial-branch=main', join(folder, 'origin.git'))
  git('remote', 'add', 'origin', join(folder, 'origin.git'))
  git('push', '--quiet', '-u', 'origin', 'main')
  return {
    ...{ folder, env, root, git, pull },
    bin: join(folder, 'bin'),
    store: join(folder, 'store'),
  }
}

/** Refuse when there is no Git, before anything is created. */
export function requireGit(env: NodeJS.ProcessEnv, what: 'tour' | 'trial') {
  try {
    execFileSync(program('git', env), ['--version'], { env, stdio: 'pipe' })
  } catch {
    throw new CliError(
      `The ${what} needs Git, and it was not found.`,
      EXIT.refused,
      'install Git, then run it again. Nothing was started.',
    )
  }
}
