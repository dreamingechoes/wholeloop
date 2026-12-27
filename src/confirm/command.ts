// Record an explicit check against approved text, using the same hearing gate as decisions (#324).
import { loadRun } from '../build/context.js'
import { workingTree } from '../build/tree.js'
import { readOutcome } from '../outcome/document.js'
import { requireReply } from '../person/heard.js'
import { criterionLines, parseSuccessCriterion } from '../plan/criteria.js'
import { planFile } from '../plan/document.js'
import { readPrdFields } from '../plan/prd-fields.js'
import { derivedExit } from '../plan/rollout-steps.js'
import { parseSpec, SUCCESS } from '../plan/spec.js'
import { releasePlan } from '../release/launch.js'
import { rolloutRules } from '../rollout/criteria.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { printJson } from '../shared/output.js'
import { checkedTree } from '../state/run-state.js'
import { appendEvent, readRun, readRunFile } from '../state/store.js'

const USAGE =
  'wl confirm <slug> "<criterion>" --note "<what the person saw>" [--not | --not-met] [--json]'

export const confirmCommand: Command = {
  summary: 'Record a check the person made',
  forms: [
    {
      usage: USAGE,
      schemas: ['confirm@1'],
      does: 'Record what you saw when you checked a criterion that only a person can check.',
      example: 'wl confirm clear-dates "An invoice is easy to read" --note "I read three"',
    },
  ],
  options: {
    '<criterion>': 'The text of the criterion, as the spec or the rollout has it.',
    note: 'What you saw.',
    not: 'The condition to go back did not happen. Only for a rollback rule of a rollout.',
    'not-met': 'It is not as the criterion says.',
  },
  async run(args, io) {
    const {
      values,
      positionals: [slug, criterion, ...extra],
    } = parse(
      args,
      {
        note: { type: 'string' },
        not: { type: 'boolean' },
        'not-met': { type: 'boolean' },
        json: { type: 'boolean' },
      },
      USAGE,
      true,
    )
    const note = values.note?.trim()
    if (!criterion?.trim() || !note || extra.length)
      throw usageError('Give the criterion and what the person saw.', USAGE)
    const loaded = loadRun(io, slug, USAGE, { allowOutside: true })
    const context = { ...loaded, run: readOutcome(loaded, io) }
    const { root, store, run } = context
    const plan = releasePlan(context)
    const spec = parseSpec(readRunFile(store, run.id, planFile(run)) ?? '')
    const lines = [
      ...criterionLines(spec.sections.get('Acceptance criteria') ?? ''),
      ...criterionLines(spec.sections.get(SUCCESS) ?? ''),
    ]
    const matches = lines.flatMap((line) => {
      const parsed = parseSuccessCriterion(line)
      return parsed?.checks.some(({ kind }) => kind === 'person') &&
        (criterion === line || criterion === parsed.text)
        ? [line]
        : []
    })
    const rollback = new Set<string>()
    for (const step of plan.rollout?.steps ?? []) {
      for (const kind of ['entry', 'exit', 'rollback'] as const) {
        if (kind === 'entry' && derivedExit(step[kind])) continue
        const rule = rolloutRules(step[kind], readPrdFields(plan.spec.sections).metrics)
        const key = `${step.exposure}% ${kind}: ${step[kind]}`
        if (
          (criterion === key || criterion === step[kind]) &&
          rule.some(({ check }) => check.kind === 'person')
        ) {
          matches.push(key)
          if (kind === 'rollback') rollback.add(key)
        }
      }
    }
    const selected = [...new Set(matches)]
    if (selected.length !== 1 || !selected[0])
      throw new CliError(
        selected.length > 1
          ? 'The criterion names more than one check.'
          : 'No approved criterion with a person check matches.',
        EXIT.refused,
        'use the full approved line or the step and criterion shown by wl rollout.',
      )
    if (rollback.has(selected[0]) && !values.not)
      throw new CliError(
        'A rollback rule can only be ruled out with wl confirm.',
        EXIT.refused,
        `run wl confirm ${slug} '${selected[0].replaceAll("'", "'\\''")}' --not --note "<what the person saw>", or record a rollback decision if it happened.`,
      )
    if (values.not && !rollback.has(selected[0]))
      throw usageError(
        'Use --not only to rule out a rollback rule. Use --not-met for other checks.',
        USAGE,
      )
    const { heard, reply } = requireReply(readRun(store, run.id), root, io)
    const tree = run.lastCheck?.passed ? workingTree(context.work) : null
    const seen = tree && run.lastCheck && checkedTree(run.lastCheck, tree) ? { tree } : {}
    const confirmation = {
      criterion: selected[0],
      note,
      met: !values.not && !values['not-met'],
      evidence: 'checked by the person' as const,
      heard,
      ...seen,
    }
    appendEvent(store, run.id, root, {
      type: 'criterion.confirmed',
      confirmation,
      ...(reply ? { replyAt: reply.at } : {}),
    })
    if (values.json)
      printJson(io, 'wholeloop/confirm@1', { run: run.id, slug: run.slug, confirmation })
    else
      io.out(
        `Checked by the person: ${confirmation.criterion} (${confirmation.met ? 'met' : 'not met'}). ${note}`,
      )
    if (!values.json && run.headless?.stop?.criteria && !confirmation.tree)
      io.out(
        `The files changed after the last check, so the run still waits. Next: wl run ${run.slug}`,
      )
    return EXIT.ok
  },
}
