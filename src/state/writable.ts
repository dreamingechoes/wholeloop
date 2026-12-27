// The records and the specs live outside the repository, where a sandbox, another owner or a full
// disk can stop wl. That is for the person to solve, so it is told as a refusal and not as a fault
// (#507).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { CliError, EXIT } from '../shared/errors.js'
import { projectsRoot, realPath, storeRoot } from './location.js'

const DENIED = ['EACCES', 'EPERM', 'EROFS', 'ENOTDIR', 'EEXIST']
const FULL = ['ENOSPC', 'EDQUOT']

interface Place {
  folder: string
  holds: string
  variable: string
}
const places = (env: NodeJS.ProcessEnv): Place[] => [
  // Inside the store when WHOLELOOP_HOME is set, so the more specific one goes first.
  { folder: projectsRoot(env), holds: 'specs and worktrees', variable: 'WHOLELOOP_PROJECTS' },
  { folder: storeRoot(env), holds: 'its records', variable: 'WHOLELOOP_HOME' },
]

function holds(folder: string, path: string): boolean {
  return [folder, realPath(folder)].some((parent) => {
    const inside = relative(parent, path)
    return !isAbsolute(inside) && inside !== '..' && !inside.startsWith('../')
  })
}

/** What stopped a write and how to solve it, or null when it is not about a folder of wl. */
export function writeRefusal(
  error: unknown,
  env: NodeJS.ProcessEnv,
  /** How the client of this session lets wl work, when its sandbox can be the reason. */
  clientNote?: string,
): CliError | null {
  const { code = '', path } = error as NodeJS.ErrnoException
  const place = path ? places(env).find(({ folder }) => holds(folder, path)) : undefined
  // A write to an open file reports no path, and a full disk needs the same remedy anywhere.
  if (FULL.includes(code))
    return new CliError(
      `There is no space left on the disk${place ? ` of ${place.folder}` : ''}, so wl cannot write ${place?.holds ?? 'its files'}.`,
      EXIT.refused,
      'free some space, then run the command again.',
    )
  if (!place || !DENIED.includes(code)) return null
  const { folder, variable } = place
  return new CliError(
    `wl cannot write ${place.holds} in ${folder}${code === 'EROFS' ? ', because it is read-only' : ''}.`,
    EXIT.refused,
    [
      code === 'EROFS'
        ? `set ${variable} to a folder that can be written.`
        : `make the folder writable, or set ${variable} to another one.`,
      ...(clientNote ? [clientNote] : []),
    ].join(' '),
  )
}

/** Fails as a real write would. Asking for the permissions of a folder says nothing of a sandbox. */
export function probeWrite(folder: string): void {
  mkdirSync(folder, { recursive: true })
  const probe = join(folder, `.probe-${process.pid}`)
  writeFileSync(probe, '.')
  rmSync(probe)
}
