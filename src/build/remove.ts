// wl build remove: deleting or untracking files in a build through wl (#286). A session whose
// shell allows only wl had no permitted way to delete a file its spec required, and tried the
// refused deletion another way; this gives it one, limited to the build's own files.
import { lstatSync, unlinkSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { parse } from '../shared/args.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { git } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { loadRun } from './context.js'

export const REMOVE_USAGE = 'wl build remove <slug> <path>... [--keep] [--json]'

/** Why a path cannot be removed, or null when it can: every path is checked before any change. */
function refusal(work: string, path: string, keep: boolean, tracked: boolean): string | null {
  const full = resolve(work, path)
  const inside = relative(work, full)
  if (!inside || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside))
    return `${path} is outside the build's checkout`
  if (inside === '.wholeloop' || inside.startsWith(`.wholeloop${sep}`))
    return `${path} is in .wholeloop/, which wl keeps`
  let stat: ReturnType<typeof lstatSync>
  try {
    stat = lstatSync(full)
  } catch {
    return `${path} does not exist`
  }
  if (stat.isDirectory()) return `${path} is a directory; name its files`
  if (keep && !tracked) return `${path} is not tracked, so --keep has nothing to do`
  return null
}

const isTracked = (work: string, path: string) => {
  try {
    git(work, ['ls-files', '--error-unmatch', '--', path])
    return true
  } catch {
    return false
  }
}

/**
 * `wl build remove`. It only touches files inside the checkout of the build, and only before its
 * commit.
 */
export async function remove(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    { keep: { type: 'boolean' }, json: { type: 'boolean' } },
    REMOVE_USAGE,
    true,
  )
  const [slug, ...paths] = positionals
  if (!paths.length) throw usageError('Name the files to remove after the slug.', REMOVE_USAGE)
  const { run, work } = loadRun(io, slug, REMOVE_USAGE)
  if (run.phase !== 'building')
    throw new CliError(
      `${run.slug} is ${run.phase}: files are removed while building, before the commit.`,
      EXIT.refused,
      run.branch ? `wl build finish ${run.slug}` : `wl build start ${run.slug}`,
    )
  const keep = Boolean(values.keep)
  const files = paths.map((path) => {
    const tracked = isTracked(work, path)
    return { path, tracked, problem: refusal(work, path, keep, tracked) }
  })
  const refused = files.filter((file) => file.problem)
  if (refused.length)
    throw new CliError(
      `Nothing was removed:\n${refused.map((file) => `- ${file.problem}`).join('\n')}`,
      EXIT.refused,
      'name only files inside the build, outside .wholeloop/, then run it again.',
    )
  for (const { path, tracked } of files) {
    if (tracked) git(work, ['rm', '--quiet', ...(keep ? ['--cached'] : []), '--', path])
    else unlinkSync(resolve(work, path))
  }
  const removed = files.map(({ path }) => ({ path, kept: keep }))
  const next = `Next: run wl check --for ${run.slug}.`
  if (values.json) {
    printJson(io, 'wholeloop/build-remove@1', { run: run.id, slug: run.slug, removed, next })
    return EXIT.ok
  }
  io.out(
    [
      ...files.map(({ path }) =>
        keep ? `Stopped tracking ${path}; it stays on disk.` : `Removed ${path}.`,
      ),
      next,
    ].join('\n'),
  )
  return EXIT.ok
}
