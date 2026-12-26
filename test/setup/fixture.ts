// A machine with only the clients that a case names, and a home of its own for their settings.
import { symlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import { LOGIN, writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import { contents, FILES, person, withOrigin } from '../helpers/own-folder.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

export const PROJECT = {
  ...FILES,
  '.gitignore': '.env\nnode_modules/\n*.log\n',
  'package-lock.json': '{"lockfileVersion":3,"packages":{}}\n',
  '.github/pull_request_template.md': '## Why\n',
}

export function machine(clients = ['claude'], extra: NodeJS.ProcessEnv = {}) {
  const bin = tempDir('wl-tools-')
  symlinkSync(process.execPath, join(bin, 'node'))
  for (const name of clients) writeExecutable(join(bin, name), '#!/bin/sh\nexit 0\n')
  writeExecutable(join(bin, 'ps'), LOGIN)
  const home = tempDir('wl-home-')
  const folders = Object.values(ADAPTERS).flatMap(({ environment }) =>
    environment.configVariables
      .filter((name) => /_(?:DIR|HOME)$/.test(name))
      .map((name) => [name, join(home, name.toLowerCase())]),
  )
  // The person's real PATH has their own clients, which would answer for the ones left out here.
  const who = person({
    ...Object.fromEntries(folders),
    HOME: home,
    PATH: [bin, '/usr/bin', '/bin'].join(':'),
    ...extra,
  })
  const call = async (cwd: string, args: string[], more: NodeJS.ProcessEnv = {}) => {
    const io = who.io(cwd, more)
    const code = await run(['setup', ...args], io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const look = async (cwd: string, more: NodeJS.ProcessEnv = {}) =>
    JSON.parse((await call(cwd, ['--json'], more)).out)
  /** Applies the page as it is now, with some choices changed. */
  const apply = async (cwd: string, ...args: string[]) =>
    call(cwd, ['--apply', (await look(cwd)).code, ...args])
  const everything = (cwd: string) => [contents(cwd), contents(home), contents(dirname(who.store))]
  return { ...who, bin, home, call, look, apply, everything }
}

export function project(files: Record<string, string> = PROJECT, origin = true) {
  const repo = tempRepo(files)
  if (origin) withOrigin(repo)
  return repo
}
