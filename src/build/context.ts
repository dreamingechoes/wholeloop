// Looks up a run by slug in the current repository; shared by build, check --for and pr.
import { existsSync, readFileSync } from 'node:fs'
import { requireRoot } from '../check/command.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { declaredDifficulty } from '../plan/difficulty.js'
import { bodyHash, parseSpec } from '../plan/spec.js'
import { checkoutPath, specPath } from '../plan/workspace.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/project.js'
import { findRun, listRuns, noRunNamed } from '../state/runs.js'

export interface RunContext {
  root: string
  store: string
  run: RunState
  /**
   * Where the build's files are: its worktree when it has one (#157), otherwise the person's
   * checkout. Git and the checks run here; the store and the work folder stay with `root`.
   */
  work: string
}

export function loadRun(
  io: Io,
  slug: string | undefined,
  usage: string,
  {
    allowDropped = false,
    allowProblem = false,
    allowQuestion = false,
  }: { allowDropped?: boolean; allowProblem?: boolean; allowQuestion?: boolean } = {},
): RunContext {
  if (!slug) throw usageError('Name the work by its slug.', usage)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const run = findRun(store, root, slug)
  if (!run)
    throw noRunNamed(slug, {
      what: 'work *',
      next: `wl plan start ${slug} "<idea>"`,
      among: listRuns(store, { repo: root }),
    })
  // A framed problem is decided, then planned; it has nothing to build, release or learn (#242).
  if (run.kind === 'problem' && !allowProblem)
    throw new CliError(
      `${run.slug} is a framed problem, not a change.`,
      EXIT.refused,
      run.phase === 'go'
        ? `plan it with wl plan start <slug> --from ${run.slug} "<idea>".`
        : `decide it with wl frame decide ${run.slug} go|hold|drop --note "<why>".`,
    )
  // A researched question ends in a brief; a frame or a plan starts from it (#254).
  if (run.kind === 'question' && !allowQuestion && !allowProblem)
    throw new CliError(
      `${run.slug} is a researched question, not a change.`,
      EXIT.refused,
      run.phase === 'briefed'
        ? `frame or plan from it with --from ${run.slug}, or drop it with wl drop ${run.slug} "<why>".`
        : `finish its brief with wl discover finish ${run.slug}.`,
    )
  if (!allowDropped) requireActiveRun(run)
  const worktree = run.worktree ? checkoutPath(root, run.worktree) : null
  return { root, store, run, work: worktree && existsSync(worktree) ? worktree : root }
}

export function requireActiveRun(run: RunState): void {
  if (run.phase === 'dropped')
    throw new CliError(`${run.slug} was dropped.`, EXIT.refused, 'wl next shows what to do next.')
}

/** A scope is approved with its initiative, which is the document the person reads. */
export function requireOwnPlan({ slug, scopeOf }: RunState): void {
  if (scopeOf)
    throw new CliError(
      `${slug} is a scope of ${scopeOf.slug}, and is planned there.`,
      EXIT.refused,
      `change initiative.md of ${scopeOf.slug}, then run wl plan check ${scopeOf.slug}.`,
    )
}

/** An initiative with scopes has no release of its own: each scope has one. */
export function requireOneRelease({ slug, scopes }: RunState, command: string): void {
  if (scopes)
    throw new CliError(
      `${slug} is released in scopes: ${scopes.map((scope) => scope.slug).join(', ')}.`,
      EXIT.refused,
      `name one of them, such as ${command} ${scopes[0]?.slug}.`,
    )
}

/** Refuses unless the spec is approved and unchanged since its approval. */
export function requireApprovedSpec({ root, run }: RunContext): void {
  // An initiative only plans; each of its slices is built as a change of its own (#138).
  if (run.kind === 'initiative')
    throw new CliError(
      run.scopeOf
        ? `${run.slug} is a scope of ${run.scopeOf.slug}, so its slices are built, not the scope itself.`
        : `${run.slug} is an initiative, so its slices are built, not the initiative itself.`,
      EXIT.refused,
      'wl next shows the slice to plan or finish next.',
    )
  const file = specPath(root, run.slug)
  if (!run.specHash)
    throw new CliError(
      `${run.slug} is not approved yet.`,
      EXIT.refused,
      `ask the person to approve the spec, then run wl plan approve ${run.slug}.`,
    )
  const spec = existsSync(file) ? parseSpec(readFileSync(file, 'utf8')) : null
  const level = spec && declaredDifficulty(spec)?.level
  if (
    !spec ||
    bodyHash(spec) !== run.specHash ||
    // The level is above the body, and it decides which model builds (#489).
    (level && level !== (run.difficulty?.level ?? 'normal'))
  )
    throw new CliError(
      `The spec for ${run.slug} changed after approval.`,
      EXIT.refused,
      `show the person the change and, once they approve it, run wl plan approve ${run.slug}.`,
    )
}
