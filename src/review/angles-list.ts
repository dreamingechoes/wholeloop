// wl review angles: every question that a review can ask, who wrote it and what would answer it. With
// --plan, those of the review of a plan before its approval (#527).

import { choiceName } from '../run/choice.js'
import { anglePlan, specAngles } from '../run/clients.js'
import { parse } from '../shared/args.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { repoRoot } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { storeRoot } from '../state/location.js'
import { angleFiles, angleProblem, angleText, brokenLine, builtIn } from './angle-files.js'
import { widest } from './angle-lines.js'

export const ANGLES = 'wl review angles [<name> [--default]] [--plan] [--json]'

/**
 * `wl review angles`. With a name it shows the whole question, and with `--default` the one of `wl`
 * even when a file replaces it.
 */
export function listAngles(args: string[], io: Io): number {
  const { values, positionals } = parse(
    args,
    { default: { type: 'boolean' }, plan: { type: 'boolean' }, json: { type: 'boolean' } },
    ANGLES,
    true,
  )
  const [name] = positionals
  if (positionals.length > 1 || (values.default && !name))
    throw usageError(values.default ? 'Name one angle.' : 'Name one angle at most.', ANGLES)
  const root = repoRoot(io.cwd)
  const store = storeRoot(io.env)
  const kind = values.plan ? 'plan' : 'review'
  const own = builtIn(kind)
  const list = `wl review angles${values.plan ? ' --plan' : ''}`
  const files = angleFiles(root, io.env, undefined, kind)
  if (name && values.default && !own.named(name))
    throw new CliError(
      `${name} does not come with wl.`,
      EXIT.refused,
      `use one of ${own.names.join(', ')}.`,
    )
  const problem = name && !values.default ? angleProblem(files, name) : undefined
  if (problem) throw new CliError(problem, EXIT.refused, `${list} lists them.`)
  const all = name
    ? [values.default ? own.named(name) : files.angles.get(name)].flatMap((one) => one ?? [])
    : [...files.angles.values()]
  // Asking for all of them says what each one would use, also those that nobody chose.
  const planOf = (names?: string[]) =>
    values.plan && root
      ? specAngles(root, store, io.env, { names })
      : anglePlan(root, store, io.env, { names })
  const chosen = planOf()
  const every = planOf([...files.angles.keys()])
  const angles = all.map((angle) => {
    const { client, model, clientFrom, modelFrom } =
      every.angles.find((item) => item.angle.name === angle.name)?.choice ?? every.refuter
    return {
      ...{ name: angle.name, about: angle.about, source: angle.source },
      ...(angle.file ? { file: angle.file } : {}),
      ...(angle.when ? { when: angle.when } : {}),
      chosen: chosen.angles.some((item) => item.angle.name === angle.name),
      ...(chosen.floor.includes(angle.name) ? { required: true as const } : {}),
      ...{ client, model, clientFrom, modelFrom },
      ...(name ? { question: angle.question } : {}),
    }
  })
  if (values.json) {
    printJson(io, 'wholeloop/review-angles@1', {
      angles,
      // What is wrong with a choice is said too, and a broken file that nobody chose only here.
      problems: [...new Set([...files.broken.map(brokenLine), ...chosen.problems])],
    })
    return EXIT.ok
  }
  if (name) {
    io.out(all.map(angleText).join('\n'))
    return EXIT.ok
  }
  const width = widest(angles.map(({ name }) => name))
  const section = (title: string, shown: typeof angles) =>
    shown.length
      ? [
          title,
          ...shown.flatMap((angle) => [
            `  ${angle.name.padEnd(width)}  ${angle.about}`,
            `  ${''.padEnd(width)}  ${[
              angle.source === 'built-in' ? 'comes with wl' : angle.file,
              ...(angle.when ? [`for ${angle.when.join(', ')}`] : []),
              ...(angle.required ? ['asked by the repository'] : []),
              choiceName(angle),
            ].join('; ')}`,
          ]),
        ]
      : []
  io.out(
    [
      ...section(
        values.plan ? 'In every review of a plan' : 'In every review',
        angles.filter(({ chosen }) => chosen),
      ),
      ...section(
        'Not chosen',
        angles.filter(({ chosen }) => !chosen),
      ),
      ...[...new Set([...files.broken.map(brokenLine), ...chosen.problems])],
      `Next: wl config set ${kind}-angles <name,name> chooses them. ${list} <name> prints one to start from.`,
    ].join('\n'),
  )
  return EXIT.ok
}
