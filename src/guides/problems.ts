// What is wrong with the guides of a repository, for wl guides and for wl doctor.

import { didYouMean } from '../shared/suggest.js'
import { guideRules } from './choose.js'
import {
  BUILT_IN,
  brokenGuide,
  brokenGuides,
  type Guides,
  guideNamed,
  readGuides,
} from './files.js'

/** Every name that a setting can use, with the ones that come with wl first. */
const namesOf = ({ repository, user }: Guides) => [
  ...new Set([...Object.keys(BUILT_IN), ...repository.keys(), ...user.keys()]),
]

/** Why a name is not a guide, with the nearest one, or undefined when it is. */
export const missing = (guides: Guides, name: string) =>
  guideNamed(guides, name) || Object.hasOwn(BUILT_IN, name)
    ? undefined
    : `There is no guide named ${name}. ${didYouMean(name, namesOf(guides)) ?? `The guides are ${namesOf(guides).join(', ')}.`}`

/** What stops a step now or later: the files, and the rules that name a guide that is not there. */
export function guideProblems(root: string | null, store: string, env: NodeJS.ProcessEnv) {
  const guides = readGuides(root, env)
  return [
    ...brokenGuides(guides).map((one) => ({ ...one, line: brokenGuide(one) })),
    ...guideRules(root, store).flatMap(({ name, pattern, from }) => {
      const problem = missing(guides, name)
      return problem ? [{ file: from, problem, line: `${pattern} in ${from}: ${problem}` }] : []
    }),
  ]
}
