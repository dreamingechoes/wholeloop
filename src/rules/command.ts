// Inspect either the whole inventory or the sources a single step needs before it runs.
import { loadRun } from '../build/context.js'
import { restrictionLines } from '../policy/policy.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { EXIT, usageError } from '../shared/errors.js'
import { printJson } from '../shared/output.js'
import { requireCheckout } from '../shared/root.js'
import { readRunFile } from '../state/store.js'
import {
  type RuleStep,
  repositoryConflicts,
  repositoryPreferences,
  repositoryRules,
  rulesFor,
  rulesLines,
  STEPS,
} from './inventory.js'
import { changedRulePaths } from './matching.js'
import { conflictLine } from './order.js'
import { unreadGuidance, unreadLines } from './unread.js'

const USAGE = 'wl rules [--step plan|build|commit|pr|release|review] [--for <slug>] [--json]'

export const rulesCommand: Command = {
  summary: "Show the repository's guidance, templates, ownership and skills",
  forms: [
    {
      usage: USAGE,
      schemas: ['rules@1'],
      does: 'List what the repository says about how to work, in the order that wl follows.',
      example: 'wl rules',
    },
  ],
  options: {
    step: 'Only what that step needs.',
    for: 'Only what applies to the paths of that piece of work.',
  },
  async run(args, io) {
    const { values } = parse(
      args,
      { step: { type: 'string' }, for: { type: 'string' }, json: { type: 'boolean' } },
      USAGE,
    )
    const step = values.step as RuleStep | undefined
    if ((step && !STEPS.includes(step)) || (values.for && !step))
      throw usageError('Choose a step when naming a run.', USAGE)
    const scope = values.for ? loadRun(io, values.for, USAGE, { allowOutside: true }) : null
    const root = scope?.work ?? requireCheckout(io.cwd)
    const description = scope
      ? (readRunFile(
          scope.store,
          scope.run.id,
          scope.run.kind === 'initiative' ? 'initiative.md' : 'spec.md',
        ) ?? scope.run.slug)
      : ''
    const inventory = repositoryRules(root, io.env)
    const paths =
      scope && step !== 'plan'
        ? changedRulePaths(
            root,
            scope.run.base,
            step === 'build'
              ? scope.run.commit
              : (scope.run.lastCheck?.after ?? scope.run.lastCheck?.tree ?? scope.run.commit),
          )
        : undefined
    const rules = step ? rulesFor(root, io.env, step, description, paths) : inventory
    const conflicts = repositoryConflicts(root, io.env, inventory)
    const unread = unreadGuidance(
      root,
      inventory,
      repositoryPreferences(root, io.env).approvals.value,
    )
    const policyRestrictions = restrictionLines(root, io)
    if (values.json)
      printJson(io, 'wholeloop/rules@1', {
        rules,
        ...(conflicts.length ? { conflicts } : {}),
        ...(unread.length ? { unreadRules: unread } : {}),
        ...(policyRestrictions.length ? { policyRestrictions } : {}),
      })
    else {
      const lines = step
        ? rulesLines(rules)
        : rules.map(
            ({ kind, file, name, description: summary, knowledgeKind, precedence }) =>
              `${knowledgeKind ? `knowledge (${knowledgeKind})` : kind}: ${file}${name ? ` · ${name}` : ''}${summary ? ` · ${summary}` : ''}${precedence ? ` · precedence: ${precedence.join(' > ')}` : ''}`,
          )
      io.out(
        [
          ...(lines.length ? lines : ['No repository rules found.']),
          ...conflicts.map(conflictLine),
          ...unreadLines(unread),
          ...policyRestrictions,
        ].join('\n'),
      )
    }
    return EXIT.ok
  },
}
