// What a research from several angles still waits for, and the command that goes on with it.
import type { ResearchAngle } from '../state/research-angles.js'
import type { StandingAngles } from './angle-files.js'

export const RUN_USAGE = 'wl discover run <slug> [--client <id>] [--model <id>] [--json]'

/** Questions that every research answers, and that this one has not taken up yet. */
export const pendingStanding = (
  standing: StandingAngles,
  angles: readonly ResearchAngle[] | undefined,
) =>
  [...standing.values()].filter(
    ({ name, when }) => !when && !angles?.some(({ angle }) => angle === name),
  )
