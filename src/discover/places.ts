// The places that a research can ask (#511). The person names them once, as research.<name>, and each
// question uses all of them or the ones chosen for it. A repository without any reads as before.

import { researchSources } from '../check/chosen.js'
import type { Config } from '../check/config.js'
import type { researchPlace } from '../contracts/research.js'
import type { Value } from '../contracts/schema.js'
import { type Binding, resolveBindings } from '../integrations/bindings.js'
import { CliError, EXIT } from '../shared/errors.js'
import { didYouMean } from '../shared/suggest.js'
import type { RunState } from '../state/run-state.js'
import { citedIssues, citedPlaces, sourceOf } from './sources.js'

export type Place = Value<typeof researchPlace>

/** Every client has them, so they need no binding. */
const OWN_PLACES = ['repository', 'web'] as const
const CHANNELS = { 'client-tool': 'tool', command: 'command', person: 'person' } as const

/** Every place that can be asked: the ones that every repository has, and the bound ones. */
export function placesOf(bindings: readonly Binding[]): Place[] {
  const bound = bindings.flatMap(({ point, channel, source, about }): Place[] => {
    const name = /^research\.(.+)$/.exec(point)?.[1]
    const known = CHANNELS[channel as keyof typeof CHANNELS]
    return name && known ? [{ name, channel: known, source, ...(about ? { about } : {}) }] : []
  })
  return [...OWN_PLACES.map((name) => ({ name })), ...bound]
}

/** The places for one question: the ones it names, else the setting, else all of them. */
export function chosenPlaces(all: readonly Place[], config: Config | null, given?: string) {
  const setting = researchSources(config)
  const names = given === undefined ? setting : given.split(',').map((name) => name.trim())
  if (!names) return [...all]
  const known = all.map(({ name }) => name)
  const unknown = names.find((name) => !known.includes(name))
  if (unknown !== undefined)
    throw new CliError(
      `${unknown ? `Unknown source ${unknown}` : 'A source has no name'}${given === undefined ? ' in research-sources' : ''}. ${didYouMean(unknown, known) ?? `The sources are ${known.join(', ')}.`}`,
      EXIT.usage,
      given === undefined
        ? 'correct it with wl config set research-sources <names>, or bind it with wl config bind research.<name>.'
        : 'name them as wl discover start shows them, separated by commas.',
    )
  return all.filter(({ name }) => names.includes(name))
}

/** The sources that a research cannot do without, also when the question names others. */
export function withRequired(
  all: readonly Place[],
  chosen: readonly Place[],
  required: readonly string[],
): Place[] {
  const unknown = required.find((name) => !all.some((place) => place.name === name))
  if (unknown)
    throw new CliError(
      `Unknown source ${unknown} in research-required. ${
        didYouMean(
          unknown,
          all.map(({ name }) => name),
        ) ?? `The sources are ${all.map(({ name }) => name).join(', ')}.`
      }`,
      EXIT.usage,
      'correct it with wl config set research-required <names>, or bind it with wl config bind research.<name>.',
    )
  return all.filter((place) => chosen.includes(place) || required.includes(place.name))
}

/** Nothing about sources is shown or recorded where nobody named one. */
export const plain = (all: readonly Place[], chosen: readonly Place[]) =>
  all.length === OWN_PLACES.length && chosen.length === all.length

const LEAD = /^[`"'*“]*([a-z][a-z0-9-]*)[`"'*”]*(?=\s*[,:;(]|\s*\.?\s*$|\.\s|\s+[“"`'#])/i

/** The named place that a finding comes from, or undefined for a file, a page or anything else. */
export function placeOf(finding: string, names: Iterable<string>): string | undefined {
  const lead = LEAD.exec(sourceOf(finding).trim())?.[1]?.toLowerCase()
  return lead && [...names].includes(lead) ? lead : undefined
}

/** Whether a place answered in this research, as the records say. */
export type Asked = 'answered' | 'failed' | 'never' | 'unknown'

interface Known {
  root: string
  chosen: readonly Place[]
  /** Every name that is a place here, also the ones that this question leaves out. */
  names: readonly string[]
  asked: ReadonlyMap<string, Asked>
  /** An address of the project itself, which is not a page of the web. */
  own: (url: string) => boolean
}

/** Which of its own places a finding without a name comes from. */
function ownPlace(finding: string, { root, own }: Known) {
  const source = sourceOf(finding)
  if (citedPlaces(root, source).length) return 'repository'
  return citedIssues(source).some(({ url }) => url && !own(url)) ? 'web' : undefined
}

/** What is wrong with where the findings come from, one line each. */
export function placeProblems(findings: readonly string[], known: Known): string[] {
  const allowed = known.chosen.map(({ name }) => name)
  return findings.flatMap((finding) => {
    const named = placeOf(finding, known.names)
    const place = named ?? ownPlace(finding, known)
    if (!place) return []
    const asked = known.asked.get(place)
    const problem = !allowed.includes(place)
      ? `is not one of the sources of this question, which are ${allowed.join(', ')}`
      : asked === 'never'
        ? 'was never asked in this research'
        : asked === 'failed'
          ? 'did not answer, so it goes to Unknowns'
          : null
    return problem ? [`The source ${place} ${problem}: ${finding}`] : []
  })
}

/** The places that this research used, in the order of the list. */
export function usedPlaces(findings: readonly string[], known: Known): string[] {
  const cited = new Set(
    findings.map((finding) => placeOf(finding, known.names) ?? ownPlace(finding, known)),
  )
  return known.chosen
    .map(({ name }) => name)
    .filter((name) => cited.has(name) || known.asked.get(name) === 'answered')
}

/** The places bound here or for this question, by name. The question decides when both have one. */
export const boundPlaces = (root: string, store: string, run: RunState): Map<string, Place> =>
  new Map(
    [...placesOf(resolveBindings(root, store)), ...(run.research?.sources ?? [])]
      .filter(({ channel }) => channel)
      .map((place) => [place.name, place]),
  )

/** Begins the reason of a finding whose place a check cannot ask, so it stays unchecked. */
export const APART = 'Only the research can ask '
