// wl discover: research a question into a short, sourced brief within a token budget (#254). wl cannot
// stop a client, so it measures what the research spent from the client's own records and says when to
// write up and when to stop; the agent's word is not asked. Another model can then check it (#456).

import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname } from 'node:path'
import { requireCheckout, requireRoot } from '../check/command.js'
import { chainOn, readConfig, researchBudget, siteOrigin } from '../check/config.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { skillInvoker } from '../cli/skill.js'
import { standing } from '../cost/budget.js'
import { spentSoFar } from '../cost/command.js'
import { noticeAccess } from '../install/access.js'
import type { AdapterContext } from '../install/adapter.js'
import { slugProblem } from '../plan/naming.js'
import { briefPath, openWorkFolder, shownPath } from '../plan/workspace.js'
import { guidanceFile } from '../rules/inventory.js'
import { checksResearch } from '../run/clients.js'
import { openCheck } from '../run/guard.js'
import { count } from '../shared/count.js'
import { remoteUrl } from '../shared/git.js'
import type { NewEvent } from '../state/events.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/project.js'
import { findRun, listRuns, noRunNamed } from '../state/runs.js'
import { spentLine } from '../state/status.js'
import { appendEvent, fullEvent, newRunId, registerRepo, writeRunFile } from '../state/store.js'
import { BRIEF_SECTIONS, briefParts, briefProblems, parseBrief } from './brief.js'
import { type BriefResults, resultLines, resultsOf, uncheckedIn } from './results.js'
import { sourceProblems } from './sources.js'
import { verifyBrief } from './verify.js'

const START_USAGE = 'wl discover start <slug> "<question>" [--json]'
const CHECK_USAGE = 'wl discover check <slug> [--json]'
const FINISH_USAGE = 'wl discover finish <slug> [--json]'
const VERIFY_USAGE = 'wl discover verify <slug> [--json]'
const RESULT_USAGE =
  'wl discover result <slug> <finding|answer> <supported|unsupported|unchecked> [--note "<what the source says>"] [--json]'

const SOURCE_RESULTS = ['supported', 'unsupported', 'unchecked'] as const

/** Without readable records, research keeps to a fixed number of rounds instead (#254). */
const ROUNDS = 3

function start(args: string[], io: Io): number {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } }, START_USAGE, true)
  const [slug = '', ...words] = positionals
  const question = words.join(' ').trim()
  const badSlug = slugProblem(slug)
  if (badSlug) throw usageError(badSlug, START_USAGE)
  if (!question) throw usageError('Ask the question in quotes after the slug.', START_USAGE)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const file = briefPath(root, slug)
  const folder = shownPath(io.cwd, dirname(file))
  // Same rule as a plan or a frame: a silent suffix would hide the clash.
  if (existsSync(dirname(file)))
    throw new CliError(
      `Work named ${slug} already exists at ${folder}.`,
      EXIT.refused,
      `choose another slug, or ask the person whether ${folder} can be removed because its work is finished.`,
    )
  const config = readConfig(root)
  const budget = researchBudget(config)
  const site = siteOrigin(config?.site)
  openWorkFolder(root, slug)
  noticeAccess(io, root)
  const run = newRunId(slug)
  registerRepo(store, root, remoteUrl(root))
  appendEvent(store, run, root, { type: 'discover.started', slug, question, budget })
  const guidance = guidanceFile(root, io.env)
  if (values.json) {
    printJson(io, 'wholeloop/discover-start@1', {
      run,
      slug,
      brief: file,
      sections: BRIEF_SECTIONS,
      budget,
      guidance,
      ...(site ? { site } : {}),
    })
    return EXIT.ok
  }
  io.out(
    [
      `Brief: ${shownPath(io.cwd, file)}`,
      `Sections: ${BRIEF_SECTIONS.join(', ')}`,
      `Budget: ${count(budget)} output tokens (research-budget)`,
      ...(site ? [`Site: ${site}`] : []),
      ...(guidance ? [`Guidance: ${guidance}`] : []),
      `Next: research as the research guide says, run wl discover check ${slug} between rounds, write the brief at that path, then run wl discover finish ${slug}`,
    ].join('\n'),
  )
  return EXIT.ok
}

/** The question run named on the command line, refused when there is none here. */
function questionRun(io: Io, slug: string | undefined, usage: string) {
  if (!slug) throw usageError('Name the question by its slug.', usage)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const run = findRun(store, root, slug)
  if (run?.kind !== 'question')
    throw noRunNamed(slug, {
      what: 'researched question *',
      next: `wl discover start ${slug} "<question>"`,
      among: listRuns(store, { repo: root }).filter((run) => run.kind === 'question'),
    })
  return { root, store, run }
}

/** Measures the spend as if `event` were recorded, then records it with what was measured. */
function measured(
  io: Io,
  store: string,
  root: string,
  run: RunState,
  /** The words of a finished brief, which a check judges. */
  finished?: { answer: string; findings: string[] },
) {
  const budget = run.research?.budget ?? researchBudget(readConfig(root))
  const context: AdapterContext = { home: io.env.HOME || homedir(), env: io.env, root }
  const pending = (spent: number | null): NewEvent =>
    finished
      ? { type: 'discover.finished', spent, budget, ...finished }
      : { type: 'discover.checked', spent, budget }
  const { spent, reason } = spentSoFar(store, run, context, fullEvent(run.id, root, pending(null)))
  appendEvent(store, run.id, root, pending(spent))
  return { spent, budget, reason, standing: standing(spent, budget) }
}

function check(args: string[], io: Io): number {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } }, CHECK_USAGE, true)
  if (positionals.length > 1) throw usageError('Name one question.', CHECK_USAGE)
  const { root, store, run } = questionRun(io, positionals[0], CHECK_USAGE)
  if (run.phase === 'briefed')
    throw new CliError(
      `${run.slug} is already briefed.`,
      EXIT.refused,
      `show the person its brief; research a new question with wl discover start <slug> "<question>".`,
    )
  const result = measured(io, store, root, run)
  const slug = run.slug
  const next = {
    under: `Next: keep researching, and run wl discover check ${slug} after the next round.`,
    near: 'Next: start writing up the brief now: what is known, with the rest as unknowns.',
    over: `Next: stop researching. Write the brief from what is known, with the rest as unknowns, then run wl discover finish ${slug}.`,
    unknown: `Next: keep to ${ROUNDS} research rounds in all, then write up the brief and run wl discover finish ${slug}.`,
  }[result.standing]
  if (values.json) {
    printJson(io, 'wholeloop/discover-check@1', {
      run: run.id,
      slug,
      spent: result.spent,
      budget: result.budget,
      standing: result.standing,
      ...(result.reason ? { reason: result.reason } : {}),
      next,
    })
    return EXIT.ok
  }
  const head =
    result.spent === null
      ? `The budget of ${count(result.budget)} output tokens cannot be checked here: ${result.reason ?? 'the client keeps no records wl can read'}.`
      : `Spent: ${count(result.spent)} of ${count(result.budget)} output tokens${result.standing === 'over' ? ', over budget' : ''}.`
  io.out([head, next].join('\n'))
  return EXIT.ok
}

/**
 * What follows a brief is the person's choice among three; only once they choose does the session
 * go on, and only with chain on (#292).
 */
function decideNext(io: Io, root: string, slug: string, results?: BriefResults): string {
  const invoke = skillInvoker(io.env, root)
  const frame = invoke('wl-frame', `--from ${slug} <problem>`)
  const plan = invoke('wl-plan', `--from ${slug} <idea>`)
  const doubtful = [results?.answer, ...(results?.findings ?? [])].some(
    (entry) => entry?.result === 'unsupported',
  )
  return `Next: show the person ${doubtful ? 'what is unsupported first, with what its source says, then ' : ''}the answer and the unknowns. They decide what follows: ${doubtful ? `correct the brief and finish it again with wl discover finish ${slug}, ` : ''}frame a problem from it with ${frame.command}, plan from it with ${plan.command}, or nothing, closing it with wl drop ${slug} "<why>".${chainOn(root) ? ' Once they choose, go on with that step in this turn.' : ''}`
}

async function verify(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } }, VERIFY_USAGE, true)
  if (positionals.length > 1) throw usageError('Name one question.', VERIFY_USAGE)
  const { root, store, run } = questionRun(io, positionals[0], VERIFY_USAGE)
  const done = await verifyBrief({ root, store, run }, io)
  const { check, seconds, tokens, problem } = done
  const results = resultsOf(check)
  const next = decideNext(io, root, run.slug, results)
  if (values.json)
    printJson(io, 'wholeloop/discover-verify@1', {
      run: run.id,
      slug: run.slug,
      check: check.id,
      client: check.client,
      model: check.model,
      seconds,
      tokens,
      results,
      ...(done.sameModel ? { sameModel: true } : {}),
      ...(done.changedCheckout ? { changedCheckout: true } : {}),
      ...(problem ? { problem } : {}),
      next,
    })
  else
    io.out(
      [
        ...resultLines(check, results),
        ...(done.sameModel
          ? ['The same model wrote the brief, so it may miss its own errors.']
          : []),
        ...(done.changedCheckout
          ? ['The checkout changed during the check. Look at git status before you go on.']
          : []),
        `The check took ${seconds}s and ${tokens === null ? 'an unknown number of' : count(tokens)} output tokens, apart from the research.`,
        next,
      ].join('\n'),
    )
  return done.recorded ? EXIT.ok : EXIT.negative
}

/** Only the model of an open check calls this, so a brief cannot be marked from a session. */
function result(args: string[], io: Io): number {
  const { values, positionals } = parse(
    args,
    { note: { type: 'string' }, json: { type: 'boolean' } },
    RESULT_USAGE,
    true,
  )
  const [slug, which = '', given, ...extra] = positionals
  const found = openCheck(io, slug)
  if (!found)
    throw new CliError(
      'Results are recorded only by the model that checks a brief.',
      EXIT.refused,
      `check a finished brief with ${VERIFY_USAGE.replace(' [--json]', '')}.`,
    )
  const { root, store, run, check } = found
  const total = check.findings.length
  const finding = which === 'answer' ? null : Number(which)
  if (finding !== null && !(Number.isSafeInteger(finding) && finding >= 1 && finding <= total))
    throw usageError(`Name a finding from 1 to ${total}, or answer.`, RESULT_USAGE)
  const chosen = SOURCE_RESULTS.find((value) => value === given)
  if (!chosen || extra.length)
    throw usageError(`The result must be one of ${SOURCE_RESULTS.join(', ')}.`, RESULT_USAGE)
  const note = values.note?.replace(/\s+/g, ' ').trim()
  if (!note && chosen !== 'supported')
    throw usageError(
      `Say ${chosen === 'unsupported' ? 'what the source says' : 'why it could not be checked'} with --note.`,
      RESULT_USAGE,
    )
  appendEvent(store, run.id, root, {
    type: 'discover.result',
    check: check.id,
    finding,
    result: chosen,
    ...(note ? { note } : {}),
  })
  if (values.json)
    printJson(io, 'wholeloop/discover-result@1', {
      run: run.id,
      slug: run.slug,
      check: check.id,
      finding,
      result: chosen,
      ...(note ? { note } : {}),
    })
  else io.out(`Recorded ${finding === null ? 'the answer' : `finding ${finding}`} as ${chosen}.`)
  return EXIT.ok
}

function finish(args: string[], io: Io): number {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } }, FINISH_USAGE, true)
  if (positionals.length > 1) throw usageError('Name one question.', FINISH_USAGE)
  const { root, store, run } = questionRun(io, positionals[0], FINISH_USAGE)
  const file = briefPath(root, run.slug)
  if (!existsSync(file))
    throw new CliError(
      `The brief at ${file} is not written yet.`,
      EXIT.refused,
      `write it there, then run wl discover finish ${run.slug}.`,
    )
  const text = readFileSync(file, 'utf8')
  const { answer, findings } = briefParts(text)
  const problems = [
    ...briefProblems(parseBrief(text)),
    ...findings.flatMap((finding) => sourceProblems(requireCheckout(io.cwd), finding)),
  ]
  if (problems.length)
    throw new CliError(
      `The brief cannot be finished yet:\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
      EXIT.refused,
      `fix each item in the brief, then run wl discover finish ${run.slug}.`,
    )
  const result = measured(io, store, root, run, { answer, findings })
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
      next,
    })
    return EXIT.ok
  }
  io.out(
    [
      ...(check && results ? resultLines(check, results) : []),
      `Brief finished: ${shownPath(io.cwd, file)} (${spentLine(result.spent, result.budget)})`,
      next,
    ].join('\n'),
  )
  return EXIT.ok
}

export const discoverCommand: Command = {
  summary: 'Research a question into a sourced brief, within a token budget',
  usage: [START_USAGE, CHECK_USAGE, FINISH_USAGE, VERIFY_USAGE, RESULT_USAGE],
  async run(args, io) {
    const [sub, ...rest] = args
    if (sub === 'start') return start(rest, io)
    if (sub === 'check') return check(rest, io)
    if (sub === 'finish') return finish(rest, io)
    if (sub === 'verify') return verify(rest, io)
    if (sub === 'result') return result(rest, io)
    throw usageError(
      'Choose start, check or finish. A finished brief can then be checked with verify.',
      `${START_USAGE} | ${CHECK_USAGE} | ${FINISH_USAGE} | ${VERIFY_USAGE}`,
    )
  },
}
