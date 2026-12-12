// wl learn <slug>: after release, check what the spec's Success section names and record what the
// person decided: keep the change, iterate on it, or remove it (#90). The decision is theirs; wl
// records it with the evidence it had.

import { loadRun } from '../build/context.js'
import { formatCriteria } from '../build/criteria.js'
import { chainOn } from '../check/config.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { initiativeComplete, sliceLine, sliceOf, sliceRuns } from '../plan/initiative.js'
import { awaitDeployment, deploymentLine } from '../release/deployment.js'
import { requireHeard, UNHEARD_LINE } from '../shared/heard.js'
import { followNext } from '../state/next.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, readRun, readRunFile } from '../state/store.js'
import { rehearseSuccess } from './rehearse.js'
import { checkSuccess } from './success.js'

const USAGE =
  'wl learn <slug> [--no-wait] [--decision keep|iterate|remove] [--note "<why>"] [--json]'
const REHEARSAL_USAGE = 'wl learn <slug> --rehearse [--json]'
const DECISIONS = ['keep', 'iterate', 'remove'] as const
const TIMEOUT_MS = 10 * 60 * 1000

export const learnCommand: Command = {
  summary: 'Check whether a released change succeeded, and record what the person decided',
  usage: [USAGE, REHEARSAL_USAGE],
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      {
        decision: { type: 'string' },
        note: { type: 'string' },
        json: { type: 'boolean' },
        'no-wait': { type: 'boolean' },
        rehearse: { type: 'boolean' },
      },
      USAGE,
      true,
    )
    const decision = values.decision
    if (values.rehearse) {
      if (decision !== undefined || values.note !== undefined || values['no-wait'])
        throw usageError('Rehearsal takes no learn decision, note or --no-wait.', REHEARSAL_USAGE)
      const { root, store, run } = loadRun(io, positionals[0], REHEARSAL_USAGE)
      return rehearseSuccess(io, root, store, run, Boolean(values.json))
    }
    if (decision !== undefined && !(DECISIONS as readonly string[]).includes(decision))
      throw usageError(`The decision must be one of ${DECISIONS.join(', ')}.`, USAGE)
    const { root, store, run } = loadRun(io, positionals[0], USAGE)
    if (run.phase !== 'released' && run.phase !== 'learned')
      throw new CliError(
        `${run.slug} is not released yet.`,
        EXIT.refused,
        run.pr ? `wl release ${run.slug}, once the pull request is merged.` : `wl pr ${run.slug}`,
      )
    // Checked before the deployment wait and the checks, so a refusal costs nothing (#275).
    const heard = decision ? requireHeard(readRun(store, run.id), root, io.env) : null
    const replaces = decision ? run.learned : null
    const deployment =
      run.merge && !values['no-wait']
        ? await awaitDeployment(
            io,
            root,
            run.merge.commit,
            run.pr?.url,
            run.slug,
            Boolean(values.json),
            run.merge.at,
          )
        : null
    const success = await checkSuccess(readRunFile(store, run.id, 'spec.md') ?? '', {
      cwd: root,
      env: io.env,
      timeoutMs: TIMEOUT_MS,
    })
    // Recorded so the checks count in the learn step when the decision comes in a later turn (#153).
    if (!decision) appendEvent(store, run.id, root, { type: 'learn.checked' })
    else
      appendEvent(store, run.id, root, {
        type: 'learn.recorded',
        decision: decision as (typeof DECISIONS)[number],
        ...(values.note ? { note: values.note } : {}),
        success,
        ...(deployment ? { deployment } : {}),
        ...(heard ? { heard } : {}),
      })
    if (values.json) {
      printJson(io, 'wholeloop/learn@1', {
        run: run.id,
        slug: run.slug,
        success,
        decision: decision ?? null,
        note: values.note ?? null,
        ...(heard ? { heard } : {}),
        ...(replaces ? { replaces } : {}),
        ...(run.merge?.confirmed === undefined ? {} : { confirmed: run.merge.confirmed }),
      })
      return EXIT.ok
    }
    const runs = run.partOf ? listRuns(store, { repo: root }) : []
    const slice = sliceOf(run, runs)
    const initiative = runs.find((candidate) => candidate.id === run.partOf?.run)
    const merged = initiative
      ? sliceRuns(initiative, runs).filter((item) => item.run?.merge).length
      : 0
    const lines = [
      ...(slice ? [sliceLine(slice), `${merged} of ${slice.of} slices merged.`] : []),
      ...(initiative && initiativeComplete(initiative, runs)
        ? [`Initiative ${initiative.slug} is complete.`]
        : []),
      ...(run.merge?.confirmed?.length
        ? [
            'Confirmed by the reviewer before the merge:',
            ...run.merge.confirmed.map((text) => `- ${text}`),
          ]
        : []),
      ...(deployment?.state === 'failed' || deployment?.state === 'unknown'
        ? [deploymentLine(deployment)]
        : []),
      ...(success.length
        ? formatCriteria(success).map((line) => line.replace(/^Criteria:$/, 'Success:'))
        : ['The spec says nothing about how to tell whether the change succeeded.']),
      decision
        ? // The note is the person's own words, so it is quoted as given rather than spliced into a sentence.
          [
            `Recorded: ${decision}.${values.note ? ` Reason: ${values.note}` : ''}`,
            ...(replaces
              ? [`Replaces ${replaces.decision}${replaces.note ? `: ${replaces.note}` : '.'}`]
              : []),
            ...(heard === 'unknown' ? [UNHEARD_LINE] : []),
            // A slice's decision leads to the next slice of its initiative (#140).
            ...(run.partOf ? [followNext(chainOn(root))] : []),
          ].join('\n')
        : `Next: ask the person whether to keep the change, iterate on it or remove it, then run wl learn ${run.slug} --decision <keep|iterate|remove> --note "<why>"`,
    ]
    io.out(lines.join('\n'))
    return EXIT.ok
  },
}
