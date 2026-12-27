// wl guides: every guide that a step can read, who wrote it and which model reads each one (#583).
import { CONFIG_PATH } from '../check/config.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { repoRoot } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { didYouMean } from '../shared/suggest.js'
import { storeRoot } from '../state/location.js'
import { guideRules, knownClients, splitPattern } from './choose.js'
import {
  BUILT_IN,
  brokenGuide,
  brokenGuides,
  GUIDE_STEPS,
  GUIDES_FOLDER,
  type GuideStep,
  type Guides,
  guideFor,
  guideNamed,
  isStep,
  type OwnGuide,
  readGuides,
  STANDARD,
} from './files.js'
import { rulesOf } from './rules.js'

const USAGE = 'wl guides [<name> <step>] [--json]'

/** Every name that a setting can use, with the ones that come with wl first. */
const namesOf = ({ repository, user }: Guides) => [
  ...new Set([...Object.keys(BUILT_IN), ...repository.keys(), ...user.keys()]),
]

const missing = (guides: Guides, name: string) =>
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

/** Refuses a setting that would stop the next step, while the person can still correct it. */
export function requireGuides(
  root: string,
  io: Io,
  value: string,
  target: 'user' | 'shared' | 'project',
): void {
  const guides = readGuides(root, io.env)
  for (const { name } of rulesOf(value)) {
    const absent = missing(guides, name)
    if (absent) throw new CliError(absent, EXIT.refused, 'wl guides lists them.')
    if (target === 'shared' && guideNamed(guides, name)?.source === 'user')
      throw new CliError(
        `Only you have the guide ${name}, so it would not work for anyone else.`,
        EXIT.refused,
        `share its folder in ${GUIDES_FOLDER}/, or add --user to keep the setting for yourself.`,
      )
    for (const step of GUIDE_STEPS) {
      const found = guideFor(guides, name, step)
      if ('problem' in found)
        throw new CliError(found.problem, EXIT.refused, 'correct it and run the command again.')
    }
  }
}

const adds = ({ pages }: OwnGuide) => [
  ...new Set(Object.values(pages).flatMap((page) => page.extends ?? [])),
]

function printText(io: Io, guides: Guides, name: string, step: string | undefined, json: boolean) {
  if (!GUIDE_STEPS.includes(step as GuideStep))
    throw usageError(`Name a step after the guide: ${GUIDE_STEPS.join(', ')}.`, USAGE)
  const absent = missing(guides, name)
  if (absent) throw new CliError(absent, EXIT.refused, 'wl guides lists them.')
  const found = guideFor(guides, name, step as GuideStep)
  if ('problem' in found)
    throw new CliError(found.problem, EXIT.refused, 'correct it and run the command again.')
  if (json) printJson(io, 'wholeloop/guides@1', { ...listed(guides, []), text: found.text })
  else io.out(found.text)
  return EXIT.ok
}

const pagesOf = (pages: readonly GuideStep[]) => ({
  steps: pages.filter(isStep),
  ...(pages.every(isStep) ? {} : { reserve: true as const }),
})

function listed(guides: Guides, rules: ReturnType<typeof guideRules>) {
  const own = [
    ...guides.repository.values(),
    // The one of the repository is read in its place.
    ...[...guides.user.values()].filter(({ name }) => !guides.repository.has(name)),
  ]
  return {
    guides: [
      ...Object.entries(BUILT_IN).map(([name, texts]) => ({
        name,
        source: 'built-in' as const,
        ...pagesOf(GUIDE_STEPS.filter((step) => texts[step] !== undefined)),
      })),
      ...own.map((guide) => {
        const pages = GUIDE_STEPS.filter((step) => guide.pages[step])
        const about = pages.map((step) => guide.pages[step]?.about)[0]
        return {
          ...{ name: guide.name, source: guide.source, ...pagesOf(pages), folder: guide.folder },
          ...(adds(guide).length ? { extends: adds(guide) } : {}),
          ...(about ? { about } : {}),
        }
      }),
    ],
    rules: rules.map(({ pattern, name, from }) => ({ pattern, guide: name, from })),
    problems: [] as string[],
  }
}

const table = (rows: readonly string[][]) => {
  const widths = rows[0]?.map((_, column) =>
    Math.max(...rows.map((row) => row[column]?.length ?? 0)),
  )
  return rows.map((row) =>
    row
      .map((cell, column) => cell.padEnd(widths?.[column] ?? 0))
      .join('  ')
      .trimEnd(),
  )
}

/** A pattern in words, when it stands for every model or for those of a client. */
function modelsOf(pattern: string, first: boolean): string {
  const { client, model } = splitPattern(pattern, knownClients())
  if (!/^\*+$/.test(model)) return pattern
  return `every ${first ? '' : 'other '}model${client ? ` of ${client}` : ''}`
}

export const guidesCommand: Command = {
  summary: 'Show the guides of each step and which model reads each one',
  usage: [USAGE],
  async run(args, io) {
    const { values, positionals } = parse(args, { json: { type: 'boolean' } }, USAGE, true)
    const [name, step, ...extra] = positionals
    if (extra.length) throw usageError('Name one guide and one step.', USAGE)
    const root = repoRoot(io.cwd)
    const store = storeRoot(io.env)
    const guides = readGuides(root, io.env)
    if (name) return printText(io, guides, name, step, values.json === true)
    const rules = guideRules(root, store)
    const found = listed(guides, rules)
    const problems = guideProblems(root, store, io.env).map(({ line }) => line)
    if (values.json) {
      printJson(io, 'wholeloop/guides@1', { ...found, problems })
      return EXIT.ok
    }
    const everyone = rules.findIndex(({ pattern }) => /^\*+$/.test(pattern))
    io.out(
      [
        ...table(
          found.guides.map((guide) => [
            guide.name,
            [...guide.steps, ...(guide.reserve ? ['reserve'] : [])].join(', ') || 'no step',
            'folder' in guide
              ? `${guide.source === 'user' ? 'yours, in ' : ''}${guide.folder}, ${guide.extends ? `adds to ${guide.extends.join(' and ')}` : `replaces ${STANDARD}`}`
              : 'comes with wl',
          ]),
        ),
        '',
        ...table([
          ...rules.map(({ pattern, name, from }, index) => [
            modelsOf(pattern, index === 0),
            `reads ${name}`,
            everyone >= 0 && index > everyone
              ? `${from}, never tried after ${rules[everyone]?.pattern}`
              : from,
          ]),
          ...(everyone >= 0
            ? []
            : [[`every ${rules.length ? 'other ' : ''}model`, `reads ${STANDARD}`, 'the default']]),
        ]),
        ...(problems.length ? ['', ...problems] : []),
        ...(rules.length
          ? []
          : [
              '',
              `Write one in ${GUIDES_FOLDER}/<name>/, and choose it with wl config set guides "*=<name>". ${CONFIG_PATH} shares it.`,
            ]),
      ].join('\n'),
    )
    return EXIT.ok
  },
}
