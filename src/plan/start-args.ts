// The arguments of wl plan start. A plan starts from one origin, so most of them exclude each other, and
// that is said before anything is read.
import { parse } from '../shared/args.js'
import { usageError } from '../shared/errors.js'
import { slugProblem } from './naming.js'

export const START_USAGE =
  'wl plan start <slug> [--type <type>|initiative] [--issue <n>] [--from <problem>|<brief>] [--after <slug> [--error <id>]] [--for <goal>] [--lesson <id>] [--in <initiative>] [--prd <path>] [--guide <name>] "<idea>" [--json]'

export type StartValues = ReturnType<typeof startArgs>['values']

/** What was asked for, when its parts can go together. */
export function startArgs(args: string[]) {
  const { values, positionals } = parse(
    args,
    {
      type: { type: 'string' },
      issue: { type: 'string' },
      after: { type: 'string' },
      error: { type: 'string' },
      lesson: { type: 'string' },
      for: { type: 'string' },
      in: { type: 'string' },
      from: { type: 'string' },
      prd: { type: 'string' },
      guide: { type: 'string' },
      json: { type: 'boolean' },
    },
    START_USAGE,
    true,
  )
  // A slice carries its initiative's problem; a lesson or a follow-up has its own origin (#244).
  if (
    values.from !== undefined &&
    (values.in !== undefined || values.lesson !== undefined || values.after !== undefined)
  )
    throw usageError(
      'A plan starts from one origin: drop --in, --lesson and --after with --from. A slice carries the problem or brief of its initiative.',
      START_USAGE,
    )
  if (values.error !== undefined && (!values.after || values.lesson !== undefined))
    throw usageError(
      'Name the released change that the error comes from with --after, and no lesson.',
      START_USAGE,
    )
  if (values.error !== undefined && (values.type ?? 'fix') !== 'fix')
    throw usageError(
      'A plan that starts from an error is a fix: drop --type or use --type fix.',
      START_USAGE,
    )
  if (
    values.for !== undefined &&
    [values.after, values.lesson, values.in, values.prd].some((other) => other !== undefined)
  )
    throw usageError(
      'An attempt of a goal starts from its history: drop --after, --lesson, --in and --prd with --for.',
      START_USAGE,
    )
  if (values.for !== undefined && values.type === 'initiative')
    throw usageError('An attempt of a goal is one change: drop --type initiative.', START_USAGE)
  if (values.type === 'initiative' && values.guide !== undefined)
    throw usageError('An initiative has one guide, for every model: drop --guide.', START_USAGE)
  return { values, positionals }
}

/** The name and the idea of a change. */
export function changeAsked(values: StartValues, positionals: readonly string[]) {
  if (values.prd !== undefined)
    throw usageError('--prd imports a document for --type initiative.', START_USAGE)
  const [slug = '', ...words] = positionals
  // The title of the error is not a name for the work, because anybody can have written it.
  const idea =
    words.join(' ').trim() ||
    (values.error === undefined ? '' : `Fix error ${values.error} of ${values.after}`)
  const badSlug = slugProblem(slug)
  if (badSlug) throw usageError(badSlug, START_USAGE)
  if (!idea) throw usageError('Describe the idea in quotes after the slug.', START_USAGE)
  if (values.in !== undefined && (values.lesson !== undefined || values.after !== undefined))
    throw usageError(
      'A slice is planned from its initiative: drop --lesson and --after, or plan it as its own change without --in.',
      START_USAGE,
    )
  return { slug, idea }
}
