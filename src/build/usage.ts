// What wl build accepts, form by form. Each form shows its own line when its arguments are wrong.
import { REMOVE_USAGE } from './remove.js'

export const START_USAGE =
  'wl build start <slug> [--limit <n>] [--review-rounds <n>] [--recheck-base] [--update] [--settings commit|use|leave] [--guide <name>]'

export const NOTE_USAGE = 'wl build note <slug> "<cause>"'

export const ANSWER_USAGE =
  'wl build answer <slug> <finding> "<reason>" | wl build answer <slug> <finding> --spec "<what it has to decide>"'

export const UNREPRODUCED_USAGE =
  'wl build unreproduced <slug> --tried "<what you looked at>" --missing "<what is needed>"'

export const USAGE = `${START_USAGE} | wl build finish <slug> | wl build commit <slug> --message "<subject>" [--why "<paragraph>"] [--by policy] | ${NOTE_USAGE} | ${ANSWER_USAGE} | ${UNREPRODUCED_USAGE} | ${REMOVE_USAGE}`
