// Looks up a run by slug in the current repository; shared by build, check --for and pr.
import { existsSync, readFileSync } from 'node:fs'
import { declaredDifficulty } from '../plan/difficulty.js'
import { bodyHash, parseSpec } from '../plan/spec.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/run-state.js'
import { findRun, listRuns, noRunNamed, refuseGoal, requireSound } from '../state/runs.js'
import { checkoutPath, specPath } from '../workspace/paths.js'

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

/**
 * The run with this name, with the folder where its work is. Refuses the kinds of work that a
 * command did not say it can handle, so a new kind never reaches it by surprise.
 */
export function loadRun(
  io: Io,
  slug: string | undefined,
  usage: string,
  {
    allowDropped = false,
    allowProblem = false,
    allowQuestion = false,
    allowOutside = false,
    allowDamaged = false,
  }: {
    allowDropped?: boolean
    allowProblem?: boolean
    allowQuestion?: boolean
    /** For a command that needs nothing of a plan or a build (#591). */
    allowOutside?: boolean
    /** For a command that only shows it, and says nothing that the lines that it lacks could change. */
    allowDamaged?: boolean
  } = {},
): RunContext {
  if (!slug) throw usageError('Name the work by its slug.', usage)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const run = findRun(store, root, slug)
  if (!run) refuseGoal(store, root, slug)
  if (!run)
    throw noRunNamed(slug, {
      what: 'work *',
      next: doorOf(usage, slug),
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
        ? `frame or plan from it with --from ${run.slug}. wl open ${run.slug} --print shows its brief.`
        : `finish its brief with wl discover finish ${run.slug}.`,
    )
  if (!allowDamaged) requireSound(store, run)
  if (!allowDropped) requireActiveRun(run)
  if (!allowOutside) requireBuiltHere(run)
  const worktree = run.worktree ? checkoutPath(root, run.worktree) : null
  return { root, store, run, work: worktree && existsSync(worktree) ? worktree : root }
}

/** How each command starts on something that it does not know, so none proposes the step of another. */
function doorOf(usage: string, slug: string): string {
  const command = /^wl ([a-z]+)/.exec(usage)?.[1] ?? ''
  if (command === 'learn' || command === 'rollout')
    return `for a change that is already in production, wl ${command} start ${slug} --change <pull request or commit> "<what it was for>".`
  if (command === 'release')
    return 'name the merged pull request by its number or its address, such as wl release 128.'
  if (command === 'pr')
    return `wl plan start ${slug} "<idea>", or wl pr start <branch> for a branch that has the change already.`
  if (['build', 'check', 'run'].includes(command)) return `wl plan start ${slug} "<idea>"`
  return 'check the name with wl status, which shows the work there is.'
}

function requireBuiltHere({ slug, outside, merge }: RunState): void {
  if (outside)
    throw new CliError(
      `${slug} follows a change that wl did not build, so it has no plan and no build.`,
      EXIT.refused,
      outside.branch && !merge
        ? `wl pr ${slug} goes on with its branch. To change it with wl, plan new work.`
        : `wl learn ${slug} says how it goes. To change it, plan new work.`,
    )
}

/** Refuses work that was dropped. */
export function requireActiveRun(run: RunState): void {
  if (run.phase === 'dropped')
    throw new CliError(`${run.slug} was dropped.`, EXIT.refused, 'wl next shows what to do next.')
}

/** A scope is approved with its initiative, which is the document the person reads. */
export function requireOwnPlan(run: RunState): void {
  const { slug, scopeOf } = run
  requireBuiltHere(run)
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
