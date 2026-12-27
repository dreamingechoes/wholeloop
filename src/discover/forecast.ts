// What the readers of a research usually cost, from earlier questions asked in the same way (#526).
import { ENOUGH, rangeText, usual } from '../cost/forecast.js'
import type { Choice } from '../run/choice.js'
import type { ResearchAngle } from '../state/research-angles.js'
import type { RunState } from '../state/run-state.js'

/** As many readers with the same models. With others, the cost says nothing about this one. */
const kindOf = (choices: readonly Choice[]) =>
  JSON.stringify(choices.map(({ client, model }) => `${client} ${model ?? ''}`).sort())

/** What readers like these usually take, or how many are missing before it can say it. */
export function researchOutlook(
  runs: readonly Pick<RunState, 'research'>[],
  choices: readonly Choice[],
): string {
  const kind = kindOf(choices)
  const samples = runs.flatMap(({ research }) => {
    const read = (research?.angles ?? []).filter(({ turns }) => turns.length)
    const turns = read.flatMap((angle) => angle.turns)
    const first = read.flatMap((angle: ResearchAngle) => angle.turns.slice(0, 1))
    if (!turns.length || read.some((angle) => !angle.read) || kindOf(first) !== kind) return []
    // A part with an unknown cost would make the next research look cheap.
    if (turns.some(({ tokens }) => tokens === null)) return []
    const starts = turns.map(({ at }) => Date.parse(at))
    const ends = turns.map(({ at, seconds }) => Date.parse(at) + seconds * 1000)
    return [
      {
        seconds: Math.ceil((Math.max(...ends) - Math.min(...starts)) / 1000),
        tokens: turns.reduce((sum, { tokens }) => sum + (tokens ?? 0), 0),
      },
    ]
  })
  const many = `${samples.length || 'no'} ${samples.length === 1 ? 'research' : 'researches'} with these readers`
  return samples.length < ENOUGH
    ? `Usually: not enough to compare yet (${many}, and it takes ${ENOUGH})`
    : `Usually: ${rangeText({
        seconds: usual(samples.map(({ seconds }) => seconds)),
        tokens: usual(samples.map(({ tokens }) => tokens)),
      })} (${many})`
}
