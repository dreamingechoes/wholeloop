// The skills embedded at build time: for each skill, its files by path inside the skill folder.

import { existsSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AdapterContext, ClientAdapter } from './adapter.js'

declare const __WL_SKILLS__: Record<string, Record<string, string>>

export const SKILLS: Readonly<Record<string, Readonly<Record<string, string>>>> = __WL_SKILLS__

function skillRoots(adapter: ClientAdapter, context: AdapterContext): string[] {
  const locations =
    context.cwd && context.root !== context.cwd
      ? [context, { ...context, root: context.cwd }]
      : [context]
  return [
    ...new Set(
      locations.flatMap((location) => [
        adapter.skillsDir('user', location),
        ...(location.root ? [adapter.skillsDir('project', location)] : []),
        ...(adapter.extraSkillDirs?.(location) ?? []),
      ]),
    ),
  ]
}

/** Use skill directories rather than their reference subdirectories as trace roots. */
export function skillTraceRoots(adapter: ClientAdapter, context: AdapterContext): string[] {
  return [
    ...new Set(
      skillRoots(adapter, context).flatMap((root) => [
        root,
        ...(existsSync(root) ? [realpathSync(root)] : []),
        ...Object.keys(SKILLS).flatMap((name) => {
          const directory = join(root, name)
          return existsSync(directory) ? [directory, realpathSync(directory)] : []
        }),
      ]),
    ),
  ]
}

/** Native clients check external paths after resolving symlinks, including shared skill installs. */
export function skillReadDirs(adapter: ClientAdapter, context: AdapterContext): string[] {
  const roots = skillRoots(adapter, context)
  return [
    ...new Set(
      roots.flatMap((root) => [
        root,
        ...(existsSync(root) ? [realpathSync(root)] : []),
        ...Object.entries(SKILLS).flatMap(([name, files]) =>
          Object.keys(files).flatMap((file) => {
            const directory = dirname(join(root, name, file))
            return existsSync(directory) ? [realpathSync(directory)] : []
          }),
        ),
      ]),
    ),
  ]
}

/** Every file of every skill, by the path where it is written. */
export const skillFiles = () =>
  Object.fromEntries(
    Object.entries(SKILLS).flatMap(([name, files]) =>
      Object.entries(files).map(([path, text]) => [join(name, path), text]),
    ),
  )
