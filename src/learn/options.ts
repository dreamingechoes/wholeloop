// What wl learn takes, as the commands and the factory give it.

export const USAGE =
  'wl learn <slug> [--no-wait] [--decision continue|keep|iterate|remove] [--note "<why>"] [--json]'

export const REHEARSAL_USAGE = 'wl learn <slug> --rehearse [--json]'

export const METRIC_USAGE =
  'wl learn <slug> [--baseline] [--metric <name> --value "<number or no data>" | --redefine <name> --note "<why>"] [--json]'

export const AGAINST_USAGE = 'wl learn <slug> --against keep|iterate|remove [--json]'

/**
 * What a person can decide about a released change. `continue` is only for a day that is not the
 * last one.
 */
export const DECISIONS = ['continue', 'keep', 'iterate', 'remove'] as const

/** Continuing only waits for the next reading, so there is nothing to argue against. */
export const FINAL = ['keep', 'iterate', 'remove'] as const

export interface LearnOptions {
  decision?: string
  note?: string
  json?: boolean
  'no-wait'?: boolean
  rehearse?: boolean
  baseline?: boolean
  metric?: string
  value?: string
  redefine?: string
}
