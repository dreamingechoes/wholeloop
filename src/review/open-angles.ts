// Prepares a change to be read from several angles: what is read, from where, and by whom.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CONFIG_PATH, reviewKeys, sharedConfigAt } from '../check/config.js'
import { changedRulePaths } from '../rules/matching.js'
import { CliError, EXIT } from '../shared/errors.js'
import { type ReviewSession, readReviews } from '../state/reviews.js'
import { ANGLE_FOLDER } from './angle-files.js'
import { prepareReview } from './prepare.js'
import { keepReview } from './records.js'
import { type AngleRun, anglesFor } from './run-angles.js'
import { answered, standing } from './score.js'

export type Prepared = Pick<ReviewSession, 'target' | 'url' | 'head' | 'base' | 'intent'> & {
  text: string
}

export type Changed = Prepared & { paths: string[] }

/** The files that a change touches, which decide the angles that it needs. */
export function withPaths(root: string, change: Prepared): Changed {
  const paths = changedRulePaths(root, change.base, change.head)
  if (!paths) throw new CliError('The change could not be read.', EXIT.refused, 'try again.')
  if (!paths.length)
    throw new CliError('There is no change to review.', EXIT.refused, 'review it once it has one.')
  return { ...change, paths }
}

/** What a change does to the questions of the repository, or to the settings that choose them. */
export function editedAngles(
  root: string,
  { paths, base, head }: Pick<Changed, 'paths' | 'base' | 'head'>,
): string[] {
  const settings = [base, head].map((commit) =>
    JSON.stringify(reviewKeys(sharedConfigAt(root, commit))),
  )
  return paths.filter(
    (path) =>
      path.startsWith(`${ANGLE_FOLDER}/`) || (path === CONFIG_PATH && settings[0] !== settings[1]),
  )
}

/**
 * The review of exactly this change, taken up where it was. What an angle answered stays while the
 * change, its description, the question and the reviewer are the same.
 */
export async function openAngles(
  { root, store, plan }: Pick<AngleRun, 'root' | 'store' | 'plan'>,
  { text, ...change }: Changed,
  /** The run that asks for it, and the reviews that its build has answered since. */
  run?: { id: string; addressed: readonly string[] },
): Promise<ReviewSession> {
  const { paths, ...compared } = change
  const same = readReviews(store, root)
    .filter(
      (record) =>
        record.angles &&
        record.target === change.target &&
        record.head === change.head &&
        record.base === change.base &&
        record.run === run?.id &&
        describes(record, text),
    )
    .at(-1)
  // The build answered what was found, so the angles that found it look again.
  const addressed = same && run?.addressed.includes(same.id)
  const kept = same?.angles?.filter(({ findings }) => !addressed || !standing(findings).length)
  const angles = anglesFor(plan, kept)
  const asked =
    same?.angles?.length === angles.length &&
    angles.every(({ angle }, index) => same.angles?.[index]?.angle === angle)
  if (same?.finished && !addressed && asked && angles.every(answered)) return same
  const edited = editedAngles(root, change)
  // A finished review may have been published, so another set of questions is another review.
  const known = same && !same.finished ? same : undefined
  const record: ReviewSession = {
    ...prepareReview(root, { ...compared, paths, answers: [], description: text }, known?.id),
    ...(known ? { started: known.started, seconds: known.seconds ?? 0 } : {}),
    ...(run ? { run: run.id } : {}),
    ...(plan.skipped.length ? { skipped: plan.skipped } : {}),
    ...(edited.length ? { editsAngles: edited } : {}),
    // Its turns belong to the review that paid for them.
    angles: known ? angles : angles.map((angle) => ({ ...angle, turns: [] })),
  }
  await keepReview(store, root, record)
  return record
}

function describes(record: ReviewSession, text: string): boolean {
  try {
    return readFileSync(join(record.folder, 'description.md'), 'utf8') === `${text.trim()}\n`
  } catch {
    return false
  }
}
