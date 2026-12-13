// Record an explicit check against approved text, using the same hearing gate as decisions (#324).
import { loadRun } from '../build/context.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT, usageError } from '../cli/errors.js'
import { printJson } from '../cli/output.js'
import { criterionLines, parseSuccessCriterion } from '../plan/criteria.js'
import { readPrdFields } from '../plan/prd-fields.js'
import { parseSpec, SUCCESS } from '../plan/spec.js'
import { releasePlan } from '../release/launch.js'
import { rolloutRules } from '../rollout/criteria.js'
import { requireHeard } from '../shared/heard.js'
import { appendEvent, readRun, readRunFile } from '../state/store.js'

const USAGE = 'wl confirm <slug> "<criterion>" --note "<what the person saw>" [--not-met] [--json]'

export const confirmCommand: Command = {
  summary: 'Record a check the person made',
  usage: [USAGE],
  async run(args, io) {
    const {
      values,
      positionals: [slug, criterion, ...extra],
    } = parse(
      args,
      {
        note: { type: 'string' },
        'not-met': { type: 'boolean' },
        json: { type: 'boolean' },
      },
      USAGE,
      true,
    )
    const note = values.note?.trim()
    if (!criterion?.trim() || !note || extra.length)
      throw usageError('Give the criterion and what the person saw.', USAGE)
    const context = loadRun(io, slug, USAGE)
    const { root, store, run } = context
    const plan = releasePlan(context)
    const spec = parseSpec(readRunFile(store, run.id, 'spec.md') ?? '')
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
    for (const step of plan.rollout?.steps ?? []) {
      for (const kind of ['entry', 'exit', 'rollback'] as const) {
        const rule = rolloutRules(step[kind], readPrdFields(plan.spec.sections).metrics)
        const key = `${step.exposure}% ${kind}: ${step[kind]}`
        if (
          (criterion === key || criterion === step[kind]) &&
          rule.some(({ check }) => check.kind === 'person')
        )
          matches.push(key)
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
    const heard = requireHeard(readRun(store, run.id), root, io.env, 'criterion.confirmed')
    const confirmation = {
      criterion: selected[0],
      note,
      met: !values['not-met'],
      evidence: 'checked by the person' as const,
      heard,
    }
    appendEvent(store, run.id, root, { type: 'criterion.confirmed', confirmation })
    if (values.json)
      printJson(io, 'wholeloop/confirm@1', { run: run.id, slug: run.slug, confirmation })
    else
      io.out(
        `Checked by the person: ${confirmation.criterion} (${confirmation.met ? 'met' : 'not met'}). ${note}`,
      )
    return EXIT.ok
  },
}
