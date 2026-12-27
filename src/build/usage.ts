// What wl build accepts, form by form. Each form shows its own line when its arguments are wrong.
import { REMOVE_USAGE } from './remove.js'

export const START_USAGE =
  'wl build start <slug> [--limit <n>] [--review-rounds <n>] [--recheck-base] [--update] [--settings commit|use|leave] [--guide <name>] [--json]'

export const FINISH_USAGE = 'wl build finish <slug> [--json]'

export const COMMIT_USAGE =
  'wl build commit <slug> --message "<subject>" [--why "<paragraph>"] [--by policy] [--json]'

export const NOTE_USAGE = 'wl build note <slug> "<cause>" [--json]'

export const ANSWER_USAGE = 'wl build answer <slug> <finding> "<reason>" [--json]'

export const SPEC_USAGE =
  'wl build answer <slug> <finding> --spec "<what it has to decide>" [--json]'

/** Both answers to a finding, for whoever gives neither as it is written. */
export const ANSWERS = `${ANSWER_USAGE} | ${SPEC_USAGE}`

export const UNREPRODUCED_USAGE =
  'wl build unreproduced <slug> --tried "<what you looked at>" --missing "<what is needed>" [--json]'

export const USAGE = `${START_USAGE} | ${FINISH_USAGE} | ${COMMIT_USAGE} | ${NOTE_USAGE} | ${ANSWERS} | ${UNREPRODUCED_USAGE} | ${REMOVE_USAGE}`
