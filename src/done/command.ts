// wl done ends work with what it has: a problem worth solving that others will plan, or a spec that
// others will build (#590). wl drop says that the work was abandoned, which would be false here.

import { skillInvoker } from '../agent/skill.js'
import { loadRun } from '../build/context.js'
import { finishGoal, namedGoal } from '../goal/end.js'
import { sliceRuns } from '../plan/initiative.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { printJson } from '../shared/output.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { appendEvent } from '../state/store.js'

const USAGE = 'wl done <slug> [--note "<why>"] [--json]'

/** What the work ends with, or why it cannot end here. */
function ending(run: RunState, runs: readonly RunState[]): string {
  const { slug } = run
  const refuse = (message: string, next: string) => new CliError(message, EXIT.refused, next)
  const drop = `wl drop ${slug} "<why>"`
  if (run.kind === 'question')
    throw run.phase === 'briefed'
      ? refuse(`${slug} already ended with its brief.`, `wl open ${slug} --print shows it.`)
      : refuse(
          `${slug} is still being researched.`,
          `finish its brief with wl discover finish ${slug}, or abandon it with ${drop}.`,
        )
  if (run.kind === 'problem') {
    if (run.phase === 'on hold')
      throw refuse(
        `${slug} already ended on hold.`,
        `nothing, until the person decides again with wl frame decide ${slug} go|drop --note "<why>".`,
      )
    if (run.phase !== 'go')
      throw refuse(
        `${slug} has no decision yet.`,
        `ask the person to decide, then run wl frame decide ${slug} go|hold|drop --note "<why>".`,
      )
    const plans = runs.filter((other) => other.from?.run === run.id && other.phase !== 'dropped')
    if (plans.length)
      throw refuse(
        `${slug} is already planned as ${plans.map((plan) => plan.slug).join(', ')}.`,
        `end that one instead: wl done ${plans[0]?.slug}.`,
      )
    return 'its decision to go ahead'
  }
  if (run.outside)
    throw refuse(
      `${slug} follows a change until the person decides about it.`,
      `${run.outside.branch && !run.merge ? `wl pr ${slug}` : `wl learn ${slug}`} shows where it is. To stop following it, use ${drop}.`,
    )
  if (run.scopeOf || run.partOf)
    throw refuse(
      `${slug} is part of ${(run.scopeOf ?? run.partOf)?.slug}, which waits for it.`,
      `build it, or leave it out with ${drop}.`,
    )
  if (run.phase === 'planning')
    throw refuse(
      `${slug} is not approved yet.`,
      `ask the person to approve it, then run wl plan approve ${slug}, or abandon it with ${drop}.`,
    )
  if (run.merge || run.phase === 'closed')
    throw refuse(
      run.merge ? `${slug} has already merged.` : `${slug} was closed without merging.`,
      run.merge && !run.learned ? `wl learn ${slug} says what is left of it.` : 'wl next.',
    )
  if (run.phase !== 'approved' || run.branch || run.preparing)
    throw refuse(
      `${slug} has a build.`,
      `${run.phase === 'committed' || run.phase === 'in review' ? `go on with wl pr ${slug}` : `go on with wl build start ${slug}`}, or abandon it with ${drop}.`,
    )
  const started = sliceRuns(run, runs).filter((slice) => slice.run)
  if (started.length)
    throw refuse(
      `${slug} has slices in progress or merged: ${started.map(({ slice }) => slice.slug).join(', ')}.`,
      `wl next says which one is due. To abandon the rest, use ${drop}.`,
    )
  return run.kind === 'initiative' ? 'its approved PRD' : 'its approved spec'
}

export const doneCommand: Command = {
  summary: 'End work with its decision or its approved spec',
  forms: [
    {
      usage: USAGE,
      schemas: ['done@1'],
      does: 'End work that goes on somewhere else: a decision to go ahead, an approved spec or a goal.',
      example: 'wl done unreadable-dates --note "The team of invoices plans it"',
    },
  ],
  options: { note: 'Who goes on with it, or why it ends here.' },
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      { note: { type: 'string' }, json: { type: 'boolean' } },
      USAGE,
      true,
    )
    if (positionals.length !== 1) throw usageError('Name one piece of work.', USAGE)
    const note = values.note?.replace(/\s+/g, ' ').trim()
    if (values.note !== undefined && !note) throw usageError('Say why after --note.', USAGE)
    const named = namedGoal(io, positionals[0])
    if (named) {
      const { id, slug } = named.goal
      const { result, already, note: said } = finishGoal(named, note)
      const next = `Next: nothing.${already === 'dropped' ? '' : ` wl goal check ${slug} is the first step to open it again.`}`
      if (values.json)
        printJson(io, 'wholeloop/done@1', {
          ...{ run: id, slug, result, next },
          ...(said ? { note: said } : {}),
        })
      else io.out(`${already ? 'Already ended' : 'Done'}: ${slug} ends with ${result}.\n${next}`)
      return EXIT.ok
    }
    const { root, store, run } = loadRun(io, positionals[0], USAGE, {
      allowProblem: true,
      allowQuestion: true,
      allowOutside: true,
    })
    const result = ending(run, listRuns(store, { repo: root }))
    // Ending it twice says the same thing once.
    if (!run.ended)
      appendEvent(store, run.id, root, { type: 'run.done', ...(note ? { note } : {}) })
    const invoke = skillInvoker(io.env, root)
    const again =
      run.kind === 'problem'
        ? invoke('wl-plan', `--from ${run.slug} <idea>`).command
        : run.kind === 'initiative'
          ? `planning one of its slices with --in ${run.slug}`
          : `wl build start ${run.slug}`
    const next = `Next: nothing. ${again} opens it again.`
    if (values.json) {
      const kept = run.ended ? run.ended.note : note
      printJson(io, 'wholeloop/done@1', {
        ...{ run: run.id, slug: run.slug, result, next },
        ...(kept ? { note: kept } : {}),
      })
    } else
      io.out(`${run.ended ? 'Already done' : 'Done'}: ${run.slug} ends with ${result}.\n${next}`)
    return EXIT.ok
  },
}
