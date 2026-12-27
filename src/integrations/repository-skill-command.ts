// wl prepare: records the draft that a skill of the repository wrote for a point of the work.
import { loadRun } from '../build/context.js'
import { sha256 } from '../install/files.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { printJson } from '../shared/output.js'
import { appendEvent, writeRunFile } from '../state/store.js'
import { resolveBindings } from './bindings.js'
import {
  draftText,
  handoffLines,
  type Preparation,
  recordedPreparation,
  skillHandoffFor,
} from './repository-skill.js'

const USAGE = 'wl prepare <slug> <point> [--activity <name>] [--json]'

const ACTIVITY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export const prepareCommand: Command = {
  summary: 'Hand preparation to a repository skill and record its local draft',
  forms: [
    {
      usage: USAGE,
      schemas: ['prepare@1'],
      does: 'Say which skill of the repository writes a draft, and record the draft when it is there.',
      example: 'wl prepare clear-dates comms.customers',
    },
  ],
  options: {
    '<point>': 'What the draft is for, as you bound it, such as comms.customers.',
    activity: 'The step of the launch that it belongs to, when there are several.',
  },
  async run(args, io) {
    const {
      values,
      positionals: [slug, point, ...extra],
    } = parse(args, { activity: { type: 'string' }, json: { type: 'boolean' } }, USAGE, true)
    if (
      !slug ||
      !point ||
      extra.length ||
      (values.activity !== undefined && !ACTIVITY.test(values.activity))
    )
      throw usageError('Name the run, integration point and optional activity.', USAGE)
    const scope = loadRun(io, slug, USAGE, { allowOutside: true })
    const binding = resolveBindings(scope.root, scope.store).find(
      (candidate) => candidate.point === point,
    )
    if (binding?.channel !== 'repository-skill')
      throw new CliError(
        `${point} has no repository skill binding.`,
        EXIT.refused,
        'run wl config show to inspect its channel.',
      )
    const handoff = skillHandoffFor(scope, binding, io.env, values.activity)
    if (!handoff)
      throw new CliError(
        `Repository skill ${binding.source} was not found.`,
        EXIT.refused,
        'run wl rules to find the repository skills.',
      )
    const draft = draftText(scope, handoff.file)
    let prepared: Preparation | undefined
    if (draft?.trim()) {
      const hash = sha256(draft)
      const earlier = recordedPreparation(scope, handoff)
      prepared = {
        point,
        skill: handoff.skill,
        file: handoff.file,
        hash,
        evidence: 'prepared by repository skill',
      }
      if (earlier?.hash !== hash) {
        // The snapshot shows which draft was recorded even if the working file is edited later.
        writeRunFile(scope.store, scope.run.id, `prepared-${hash}.md`, draft)
        appendEvent(scope.store, scope.run.id, scope.root, {
          type: 'integration.prepared',
          preparation: prepared,
        })
      }
    }
    if (values.json)
      printJson(io, 'wholeloop/prepare@1', {
        run: scope.run.id,
        slug,
        handoff,
        ...(prepared ? { prepared } : {}),
      })
    else
      io.out(
        prepared
          ? `${point}: ${prepared.evidence} ${prepared.skill}. Draft: ${prepared.file}.`
          : handoffLines(handoff).join('\n'),
      )
    return EXIT.ok
  },
}
