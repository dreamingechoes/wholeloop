// wl discover finish: what a brief needs before a later step can start from it. wl reads where each
// finding comes from in the records, so the word of the session is not enough (#254, #511, #526).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { skillInvoker } from '../agent/skill.js'
import { chainOn } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { siteOrigin } from '../check/settings/work.js'
import type { researchSources } from '../contracts/research.js'
import type { Value } from '../contracts/schema.js'
import { standing } from '../cost/budget.js'
import { hostFor } from '../hosts/index.js'
import { withFrontMatter } from '../plan/spec.js'
import { personDecides } from '../policy/decision.js'
import { checksResearch, researchWays } from '../run/clients.js'
import { parse } from '../shared/args.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireCheckout } from '../shared/root.js'
import { LOOKED } from '../state/brief-check.js'
import type { NewEvent, RunEvent } from '../state/events.js'
import { asked as askedAngles, type ResearchAngle } from '../state/research-angles.js'
import type { RunState } from '../state/run-state.js'
import { findRun } from '../state/runs.js'
import { appendEvent, readRun, writeRunFile } from '../state/store.js'
import { spentLine } from '../status/runs.js'
import { briefPath, shownPath } from '../workspace/paths.js'
import { standingAngles } from './angle-files.js'
import { readRecords } from './asked.js'
import { briefCounts, briefParts, briefProblems, countsText, parseBrief } from './brief.js'
import {
  lookedResults,
  returned,
  silence,
  strayProblems,
  unknownOf,
  withDoubts,
  withGaps,
  withUnknowns,
} from './from-angles.js'
import { pendingStanding } from './pending.js'
import { placeOf, placeProblems, plain, usedPlaces } from './places.js'
import { questionPlaces, questionRun, spentWith } from './question.js'
import { type BriefResults, resultLines, resultsOf, uncheckedIn } from './results.js'
import { sourceProblems } from './sources.js'

export const FINISH_USAGE = 'wl discover finish <slug> [--without <source> --note "<why>"] [--json]'

/** Measures the spend as if `event` were recorded, then records it with what was measured. */
export function measured(
  io: Io,
  store: string,
  root: string,
  run: RunState,
  /** The words of a finished brief, which a check judges. */
  finished?: Pick<
    Extract<RunEvent, { type: 'discover.finished' }>,
    'sources' | 'looked' | 'without' | 'found'
  > & { answer: string; findings: string[] },
) {
  const pending = (spent: number | null, budget: number): NewEvent =>
    finished
      ? { type: 'discover.finished', spent, budget, ...finished }
      : { type: 'discover.checked', spent, budget }
  const { spent, budget, reason, cost } = spentWith(io, store, root, run, pending)
  appendEvent(store, run.id, root, {
    ...pending(spent, budget),
    ...(finished && cost ? { cost } : {}),
  } as NewEvent)
  return { spent, budget, reason, standing: standing(spent, budget) }
}

/**
 * A finished brief is an end (#590). The person may go on from it, and only once they choose does
 * the session follow, and only with chain on (#292).
 */
export function decideNext(io: Io, root: string, slug: string, results?: BriefResults): string {
  const invoke = skillInvoker(io.env, root)
  const frame = invoke('wl-frame', `--from ${slug} <problem>`)
  const plan = invoke('wl-plan', `--from ${slug} <idea>`)
  const doubtful = [results?.answer, ...(results?.findings ?? [])].some(
    (entry) => entry?.result === 'unsupported',
  )
  return `Next: show the person ${doubtful ? 'what is unsupported first, with what its source says, then ' : ''}the answer and the unknowns. Nothing else is needed. ${doubtful ? `If they ask to correct the brief, finish it again with wl discover finish ${slug}. ` : ''}If they want to go on, now or later: ${frame.command} frames a problem from it, and ${plan.command} plans from it.${chainOn(root) ? ' Once they choose, go on with that step in this turn.' : ''}`
}

const UNREADABLE = 'the client keeps no records of its tools that wl can read'

function sourceLines(sources: Value<typeof researchSources> | undefined): string[] {
  if (!sources) return []
  return [
    `Sources: ${sources.used.join(', ') || 'none was named'}${sources.unchecked ? `. Not checked, because ${sources.unchecked}` : ''}.`,
    ...(sources.outside.length
      ? [
          `Also used, and not one of its sources: ${sources.outside.join(', ')}. Tell the person, because it can hold data that is not for this repository.`,
        ]
      : []),
  ]
}

/** What the readers of this question left, with the standing questions that nobody took up. */
function briefAngles(root: string, io: Io, run: RunState, on: boolean): ResearchAngle[] {
  const known = run.research?.angles
  const pending = on ? pendingStanding(standingAngles(root, io.env), known) : []
  return [
    ...askedAngles(known),
    ...pending.map(({ name, source, question }) => ({
      ...{ angle: name, source, question, findings: [], turns: [] },
    })),
  ]
}

/** The required sources that did not answer, and that the person decided to do without. */
function gapsOf(
  io: Io,
  { root, run, events }: { root: string; run: RunState; events: readonly RunEvent[] },
  required: readonly string[],
  answered: ReadonlySet<string>,
  given: { without?: string; note?: string },
) {
  const silent = required.filter((name) => !answered.has(name))
  const source = given.without?.trim()
  const note = given.note?.replace(/\s+/g, ' ').trim()
  if (source !== undefined) {
    if (!silent.includes(source))
      throw new CliError(
        `${source || 'That source'} is not a required source without an answer.`,
        EXIT.refused,
        silent.length ? `the ones without an answer: ${silent.join(', ')}.` : 'finish it as it is.',
      )
    if (!note) throw usageError('Say why the brief can do without it.', FINISH_USAGE)
    // The person has to know that it did not answer before they decide.
    const since = Math.max(
      ...events
        .filter(({ type }) => type !== 'discover.checked' && type !== 'step.forecast')
        .map(({ at }) => Date.parse(at)),
    )
    personDecides(root, io, since)
  }
  const without = [
    ...(run.research?.without ?? []).filter(
      (gap) => silent.includes(gap.source) && gap.source !== source,
    ),
    ...(source && note ? [{ source, note }] : []),
  ]
  const open = silent.filter((name) => !without.some((gap) => gap.source === name))
  if (open.length)
    throw new CliError(
      `The brief needs an answer from ${open.join(' and ')}, which ${open.length === 1 ? 'is a required source' : 'are required sources'} here (research-required).`,
      EXIT.refused,
      `ask ${open.length === 1 ? 'it' : 'them'} again. If ${open.length === 1 ? 'it' : 'one of them'} cannot answer, tell the person: only they can finish without it, with wl discover finish ${run.slug} --without ${open[0]} --note "<why>".`,
    )
  return without
}

/**
 * `wl discover finish`. A source that was not asked keeps the brief open, unless the person does
 * without it and says why.
 */
export function finish(args: string[], io: Io): number {
  const { values, positionals } = parse(
    args,
    { without: { type: 'string' }, note: { type: 'string' }, json: { type: 'boolean' } },
    FINISH_USAGE,
    true,
  )
  if (positionals.length > 1) throw usageError('Name one question.', FINISH_USAGE)
  if ((values.without === undefined) !== (values.note === undefined))
    throw usageError('Name the source to do without, and say why with --note.', FINISH_USAGE)
  const { root, store, run } = questionRun(io, positionals[0], FINISH_USAGE)
  const file = briefPath(root, run.slug)
  if (!existsSync(file))
    throw new CliError(
      `The brief at ${file} is not written yet.`,
      EXIT.refused,
      `write it there, then run wl discover finish ${run.slug}.`,
    )
  const written = readFileSync(file, 'utf8')
  const { findings } = briefParts(written)
  const checkout = requireCheckout(io.cwd)
  const places = questionPlaces(root, store, run)
  const names = [...new Set([...places.all, ...places.chosen].map(({ name }) => name))]
  const named = !plain(places.all, places.chosen)
  const events = readRun(store, run.id)
  const records = readRecords(places.chosen, events, io.env, root)
  const ways = researchWays(root, store, run.flow)
  const angles = briefAngles(root, io, run, ways.on)
  const asked = new Map(records.asked)
  for (const { source, read } of angles) if (read) asked.set(source, 'answered')
  const site = siteOrigin(readConfig(root)?.site)
  const known = {
    root: checkout,
    chosen: places.chosen,
    names,
    asked,
    // An issue and the released product are the project itself, and not a page somebody wrote.
    own: (url: string) =>
      Boolean(site && url.startsWith(site)) ||
      hostFor(root, io.env).issueNumber({ id: '', url }) !== null,
  }
  const problems = [
    ...briefProblems(parseBrief(written)),
    // What a named place calls its own can look like a file.
    ...findings.flatMap((finding) =>
      placeOf(finding, names) ? [] : sourceProblems(checkout, finding),
    ),
    ...(named ? placeProblems(findings, known) : []),
    ...strayProblems(findings, angles, (finding) => placeOf(finding, names), records.asked),
  ]
  if (problems.length)
    throw new CliError(
      `The brief cannot be finished yet:\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
      EXIT.refused,
      `fix each item in the brief, then run wl discover finish ${run.slug}.`,
    )
  const answered = new Set(usedPlaces(findings, known))
  const without = gapsOf(io, { root, run, events }, ways.required, answered, values)
  // What another angle found in the same source does not answer this one.
  const alone = new Set(
    usedPlaces(
      findings.filter((finding) => !returned(finding, angles)),
      { ...known, asked: records.asked },
    ),
  )
  const unknowns = [
    ...angles.flatMap((angle) => {
      const place = places.chosen.find(({ name }) => name === angle.source)
      const own = alone.has(angle.source) && !angle.read ? 'answered' : undefined
      const why = silence(angle, place, own ?? records.asked.get(angle.source))
      return why ? [{ source: angle.source, ...unknownOf(angle, why) }] : []
    }),
  ]
  const gaps = without
    .filter(({ source }) => !unknowns.some((unknown) => unknown.source === source))
    .map(({ source, note }) => ({
      mark: `(from ${source})`,
      line: `What it would say (from ${source}): the brief was finished without it. ${note}`,
    }))
  const whole = withGaps(withUnknowns(withDoubts(written, angles), [...unknowns, ...gaps]), without)
  const sources = named
    ? {
        used: usedPlaces(findings, known),
        outside: records.outside,
        ...(records.checked ? {} : { unchecked: UNREADABLE }),
      }
    : undefined
  const text = sources
    ? withFrontMatter(whole, {
        sources: sources.used.join(', '),
        ...(sources.outside.length ? { 'also-used': sources.outside.join(', ') } : {}),
        ...(sources.unchecked ? { 'sources-checked': 'no' } : {}),
      })
    : whole
  if (text !== written) writeFileSync(file, text)
  const last = briefParts(text)
  const found = briefCounts(text)
  // Another model that checked the whole brief knows more than the reader of one source.
  const looked =
    run.research?.check && run.research.check.id !== LOOKED
      ? null
      : lookedResults(last.findings, angles)
  const result = measured(io, store, root, run, {
    ...{ answer: last.answer, findings: last.findings, found },
    ...(sources ? { sources } : {}),
    ...(looked ? { looked } : {}),
    ...(without.length ? { without } : {}),
  })
  // The store keeps the brief as it was finished, as it keeps an approved spec.
  writeRunFile(store, run.id, 'brief.md', text)
  const check = findRun(store, root, run.slug)?.research?.check
  const results = check && resultsOf(check)
  const next =
    checksResearch(root, store) && uncheckedIn(check)
      ? `Next: run wl discover verify ${run.slug}, so that another model reads each source. It can take up to ten minutes. Then do what its Next: line says.`
      : decideNext(io, root, run.slug, results)
  if (values.json) {
    printJson(io, 'wholeloop/discover-finish@1', {
      run: run.id,
      slug: run.slug,
      brief: file,
      spent: result.spent,
      budget: result.budget,
      standing: result.standing,
      ...(results ? { results } : {}),
      ...(sources ? { sources } : {}),
      ...(without.length ? { without } : {}),
      found,
      next,
    })
    return EXIT.ok
  }
  io.out(
    [
      ...(check && results ? resultLines(check, results) : []),
      `Brief finished: ${shownPath(io.cwd, file)} (${countsText(found)}; ${spentLine(result.spent, result.budget)})`,
      ...sourceLines(sources),
      next,
    ].join('\n'),
  )
  return EXIT.ok
}
