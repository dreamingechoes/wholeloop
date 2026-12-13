// wl discover start | check | finish: research a question into a short, sourced brief within a
// token budget (#254). wl cannot stop a client, so it measures what the research spent from the
// client's own records and says when to write up and when to stop; the agent's word is not asked.
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, relative } from 'node:path'
import { requireRoot } from '../check/command.js'
import { chainOn, readConfig, researchBudget, siteOrigin } from '../check/config.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { skillInvoker } from '../cli/skill.js'
import { standing } from '../cost/budget.js'
import { spentSoFar } from '../cost/command.js'
import type { AdapterContext } from '../install/adapter.js'
import { slugProblem } from '../plan/naming.js'
import { briefPath, workDir } from '../plan/workspace.js'
import { guidanceFile } from '../rules/inventory.js'
import { count } from '../shared/count.js'
import { remoteUrl } from '../shared/git.js'
import type { NewEvent } from '../state/events.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/project.js'
import { findRun } from '../state/runs.js'
import { spentLine } from '../state/status.js'
import { appendEvent, fullEvent, newRunId, registerRepo, writeRunFile } from '../state/store.js'
import { BRIEF_SECTIONS, briefProblems, parseBrief } from './brief.js'

const START_USAGE = 'wl discover start <slug> "<question>" [--json]'
const CHECK_USAGE = 'wl discover check <slug> [--json]'
const FINISH_USAGE = 'wl discover finish <slug> [--json]'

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
  const folder = relative(io.cwd, dirname(file)) || dirname(file)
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
  workDir(root)
  mkdirSync(dirname(file), { recursive: true })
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
      `Brief: ${relative(io.cwd, file) || file}`,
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
    throw new CliError(
      `No researched question named ${slug} here.`,
      EXIT.refused,
      `wl discover start ${slug} "<question>"`,
    )
  return { root, store, run }
}

/** Measures the spend as if `event` were recorded, then records it with what was measured. */
function measured(
  io: Io,
  store: string,
  root: string,
  run: RunState,
  type: 'discover.checked' | 'discover.finished',
) {
  const budget = run.research?.budget ?? researchBudget(readConfig(root))
  const context: AdapterContext = { home: io.env.HOME || homedir(), env: io.env, root }
  const pending = (spent: number | null): NewEvent => ({ type, spent, budget })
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
  const result = measured(io, store, root, run, 'discover.checked')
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
  const problems = briefProblems(parseBrief(text))
  if (problems.length)
    throw new CliError(
      `The brief cannot be finished yet:\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
      EXIT.refused,
      `fix each item in the brief, then run wl discover finish ${run.slug}.`,
    )
  const result = measured(io, store, root, run, 'discover.finished')
  // The store keeps the brief as it was finished, as it keeps an approved spec.
  writeRunFile(store, run.id, 'brief.md', text)
  const invoke = skillInvoker(io.env, root)
  const frame = invoke('wl-frame', `--from ${run.slug} <problem>`)
  const plan = invoke('wl-plan', `--from ${run.slug} <idea>`)
  // What follows a brief is the person's choice among three; only once they choose does the
  // session go on, and only with chain on (#292).
  const next = `Next: show the person the answer and the unknowns. They decide what follows: frame a problem from it with ${frame.command}, plan from it with ${plan.command}, or nothing, closing it with wl drop ${run.slug} "<why>".${chainOn(root) ? ' Once they choose, go on with that step in this turn.' : ''}`
  if (values.json) {
    printJson(io, 'wholeloop/discover-finish@1', {
      run: run.id,
      slug: run.slug,
      brief: file,
      spent: result.spent,
      budget: result.budget,
      standing: result.standing,
      next,
    })
    return EXIT.ok
  }
  io.out(
    [
      `Brief finished: ${relative(io.cwd, file) || file} (${spentLine(result.spent, result.budget)})`,
      next,
    ].join('\n'),
  )
  return EXIT.ok
}

export const discoverCommand: Command = {
  summary: 'Research a question into a sourced brief, within a measured token budget',
  usage: [START_USAGE, CHECK_USAGE, FINISH_USAGE],
  async run(args, io) {
    const [sub, ...rest] = args
    if (sub === 'start') return start(rest, io)
    if (sub === 'check') return check(rest, io)
    if (sub === 'finish') return finish(rest, io)
    throw usageError(
      'Choose start, check or finish.',
      `${START_USAGE} | ${CHECK_USAGE} | ${FINISH_USAGE}`,
    )
  },
}
