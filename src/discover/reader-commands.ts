// wl discover finding and read: how a reader that wl started says what its source has (#526). They work
// only inside its turn, so nobody else can add a finding in its name.

import { openAngle } from '../run/guard.js'
import { parse } from '../shared/args.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireCheckout } from '../shared/root.js'
import { appendEvent } from '../state/store.js'
import { RUN_USAGE } from './pending.js'
import type { Place } from './places.js'
import { questionPlaces } from './question.js'
import { citedPlaces, sourceProblems } from './sources.js'

const FINDING_USAGE =
  'wl discover finding <slug> --at "<place>" --note "<what it says>" [--matters] [--json]'
const READ_USAGE = 'wl discover read <slug> [--missing "<what you did not find>"] [--json]'

const oneLine = (text: string | undefined) => text?.replace(/\s+/g, ' ').trim() || undefined

/** A refusal that the reader can correct. It is told how, and its turn goes on. */
const again = (message: string, next: string): never => {
  throw new CliError(message, EXIT.negative, next)
}

function reading(io: Io, slug: string | undefined, usage: string) {
  const open = openAngle(io, slug)
  if (!open || open.refutes)
    throw new CliError(
      'Only a reader that wl started can record what its source says.',
      EXIT.refused,
      `start the readers with ${RUN_USAGE.replace(/ \[.*$/, '')}, and write what your session finds in the brief.`,
    )
  if (open.angle.read) throw usageError('This reader said already that it is done.', usage)
  return open
}

/** What makes a place too vague to go back to. */
function placeProblem(place: Place, at: string, checkout: string): string | undefined {
  if (place.name === 'web')
    return /https?:\/\/\S+/.test(at) ? undefined : 'Name the page by its address.'
  if (place.name !== 'repository') return undefined
  const [problem] = sourceProblems(checkout, `Source: ${at}`)
  if (problem) return problem.replace(/: Source: .*$/, '.')
  return citedPlaces(checkout, at).length
    ? undefined
    : 'Name a file and its lines, such as src/export.ts:40-75.'
}

/** `wl discover finding`. It refuses one without the place where it was read. */
export function recordFinding(args: string[], io: Io): number {
  const { values, positionals } = parse(
    args,
    {
      at: { type: 'string' },
      note: { type: 'string' },
      matters: { type: 'boolean' },
      json: { type: 'boolean' },
    },
    FINDING_USAGE,
    true,
  )
  const [slug, ...extra] = positionals
  const { root, store, run, angle } = reading(io, slug, FINDING_USAGE)
  // The source of a finding comes after that word, so a finding cannot have another one.
  const note = oneLine(values.note)?.replace(/\bsource:/gi, 'source')
  const at = oneLine(values.at)?.replace(/^source:\s*/i, '')
  if (!note || !at || extra.length)
    throw usageError(
      'Give the place, and one sentence with what it says, in quotes.',
      FINDING_USAGE,
    )
  const { chosen } = questionPlaces(root, store, run)
  const place = chosen.find(({ name }) => name === angle.source) ?? { name: angle.source }
  const problem = placeProblem(place, at, requireCheckout(io.cwd))
  if (problem) again(problem, 'record it again with a place that somebody can go back to.')
  const named = place.channel && !at.toLowerCase().startsWith(place.name)
  const where = named ? `${place.name}, ${at}` : at
  const matters = values.matters ? { matters: true as const } : {}
  const fields = { angle: angle.angle, finding: note, where, ...matters }
  appendEvent(store, run.id, root, { type: 'discover.angle-found', ...fields })
  if (values.json)
    printJson(io, 'wholeloop/discover-finding@1', { run: run.id, slug: run.slug, ...fields })
  else io.out(`Recorded finding ${angle.findings.length + 1}.`)
  return EXIT.ok
}

/** `wl discover read`. The reader says that it finished, also when it found nothing. */
export function endReading(args: string[], io: Io): number {
  const { values, positionals } = parse(
    args,
    { missing: { type: 'string' }, json: { type: 'boolean' } },
    READ_USAGE,
    true,
  )
  const { root, store, run, angle } = reading(io, positionals[0], READ_USAGE)
  const missing = oneLine(values.missing)
  const fields = { angle: angle.angle, ...(missing ? { missing } : {}) }
  appendEvent(store, run.id, root, { type: 'discover.angle-read', ...fields })
  if (values.json)
    printJson(io, 'wholeloop/discover-read@1', { run: run.id, slug: run.slug, ...fields })
  else
    io.out(
      `Recorded ${angle.findings.length} ${angle.findings.length === 1 ? 'finding' : 'findings'}. End the turn here.`,
    )
  return EXIT.ok
}
