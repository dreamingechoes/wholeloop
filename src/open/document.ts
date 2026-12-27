// The result of a step outside the store (#590): a person takes a brief, a problem or a spec to an
// issue, a page or a file of the repository, where the notes of wl at its top would say nothing.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { writtenFile } from '../plan/document.js'
import { parseSpec } from '../plan/spec.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { GoalState } from '../state/goals.js'
import { realPath } from '../state/location.js'
import type { RunState } from '../state/run-state.js'
import { readRunFile } from '../state/store.js'
import { briefPath, goalPath, initiativePath, problemPath, workFolder } from '../workspace/paths.js'

/** The document as it was finished, decided or approved. Before that, as it is written so far. */
export function documentOf(store: string, root: string, run: RunState): string {
  const slug = run.scopeOf?.slug ?? run.slug
  const id = run.scopeOf?.run ?? run.id
  const own = writtenFile(run)
  const [name, path] =
    run.kind === 'question'
      ? ['brief.md', briefPath(root, slug)]
      : run.kind === 'problem'
        ? ['problem.md', problemPath(root, slug)]
        : run.kind === 'initiative'
          ? ['initiative.md', initiativePath(root, slug)]
          : [own, join(workFolder(root, slug), own)]
  return readDocument(store, { id, slug: run.slug, name, path })
}

/** A goal as the person agreed it, or as it is written so far. */
export const goalDocument = (store: string, root: string, { id, slug }: GoalState): string =>
  readDocument(store, { id, slug, name: 'goal.md', path: goalPath(root, slug) })

function readDocument(
  store: string,
  { id, slug, name, path }: { id: string; slug: string; name: string; path: string },
): string {
  const text =
    readRunFile(store, id, name) ?? (existsSync(path) ? readFileSync(path, 'utf8') : null)
  if (!text?.trim())
    throw new CliError(
      `${slug} has no ${name} yet.`,
      EXIT.refused,
      `write it at ${path}, as its step says.`,
    )
  return `${parseSpec(text).body.trim()}\n`
}

/** Writes a new file of the checkout, and never anything else. */
export function writeDocument(checkout: string, cwd: string, to: string, text: string): string {
  const file = resolve(cwd, to)
  // A link inside the repository can lead out of it.
  const inside = relative(realPath(checkout), realPath(file))
  if (!inside || isAbsolute(inside) || inside.split(sep)[0] === '..')
    throw new CliError(
      `${to} is outside the repository.`,
      EXIT.refused,
      'name a file inside it, or send the output of --print where you need it.',
    )
  if (inside.split(sep)[0] === '.git')
    throw new CliError(`${to} belongs to Git.`, EXIT.refused, 'name another file.')
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text, { flag: 'wx' })
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    if (code !== 'EEXIST' && code !== 'ENOTDIR' && code !== 'EISDIR') throw error
    throw new CliError(
      `${to} already exists, or a file is where its folder would be.`,
      EXIT.refused,
      'name a new file.',
    )
  }
  return file
}
