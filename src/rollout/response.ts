// What wl rollout answers: the standing of the flag, and the one thing to do next.

import { type BoardStanding, boardLines } from '../board/standing.js'
import type { SkillHandoff } from '../integrations/repository-skill.js'
import type { ErrorView } from '../product-errors/read.js'
import { ERRORS_NEXT, errorLines } from '../product-errors/text.js'
import { EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import type { proposeFlagBinding } from './binding-proposal.js'
import { type RolloutState, rolloutLine, unsent } from './state.js'

/** The command that answers a criterion, or null when nobody has to. */
export function criterionCommand(slug: string, criterion: RolloutState['criteria'][number]) {
  const { kind, confirm, reading } = criterion
  if (confirm)
    return `wl confirm ${slug} '${confirm.replaceAll("'", "'\\''")}'${kind === 'rollback' ? ' --not' : ''} --note "<what the person saw>"`
  if (reading) return `wl learn ${slug} --metric ${reading} --value "<reading>"`
  return null
}

/** Print where the rollout is. It records nothing. */
export function response(
  io: Io,
  slug: string,
  run: string,
  state: RolloutState,
  json?: boolean,
  proposal?: NonNullable<ReturnType<typeof proposeFlagBinding>>,
  handoffs: SkillHandoff[] = [],
  preparedLines: string[] = [],
  board: BoardStanding | null = null,
  errors: ErrorView | null = null,
) {
  if (json)
    printJson(io, 'wholeloop/rollout@1', {
      run,
      slug,
      rollout: state,
      ...(proposal ? { bindingProposal: proposal } : {}),
      ...(handoffs.length ? { handoffs } : {}),
      ...(board ? { board } : {}),
      ...(errors ? { errors: errors.report } : {}),
    })
  else if (proposal)
    io.out(
      [
        `The merged slice ${proposal.slice} has a Success command reading ${state.flag}.`,
        proposal.command,
        `Next: offer the binding, or record the person's decline with wl rollout ${slug} --decline-binding --note "<why>".`,
      ].join('\n'),
    )
  else
    io.out(
      [
        ...(state.drift
          ? [
              `Exposure moved outside a recorded step: read ${state.drift.observed}%, last recorded ${state.drift.recorded}%.`,
              `Next: ask the person whether to record it with wl rollout ${slug} --decision adopt --note "<why>" or prepare the previous exposure with wl rollout ${slug} --decision restore --note "<why>".`,
            ]
          : []),
        `Rollout: ${rolloutLine({ rollout: state })} (${state.exposure.evidence}).`,
        ...(state.exposure.detail ? [state.exposure.detail] : []),
        ...boardLines(board),
        ...preparedLines,
        ...(state.baselineProblems ?? []),
        ...state.criteria.map(
          ({ kind, text, met, evidence, value }) =>
            `- ${kind}: ${text} · ${met === null ? 'unverified' : met ? 'met' : 'not met'}${value ? ` (${value})` : ''} (${evidence})`,
        ),
        ...state.criteria.flatMap((criterion) => {
          const command = criterionCommand(slug, criterion)
          return command
            ? [`Run ${command}.`]
            : criterion.note
              ? [`Checked by the person: ${criterion.note}`]
              : []
        }),
        ...errorLines(errors?.report, slug),
        ...(state.decision
          ? [
              `Decision: ${state.decision.correction ?? state.decision.decision} · ${state.decision.note}`,
            ]
          : []),
        ...(state.pending
          ? [
              `Prepared change: ${state.pending.change}`,
              ...state.pending.messages.flatMap(({ audience, text, skill }) => [
                `Draft for ${audience}${skill ? ` (prepare with ${skill})` : ''}:`,
                text,
              ]),
              `Next: run wl rollout ${slug} --applied after the person applies the change.`,
            ]
          : state.due === 'observe' && state.exposure.channel === 'person'
            ? [
                `Next: ask the person for the exposure, then run wl rollout ${slug} --exposure <percent>.`,
              ]
            : errors?.report.errors.length
              ? [ERRORS_NEXT]
              : []),
        ...(state.steps.at(-1)?.policy
          ? unsent(state).flatMap(({ audience, text }) => [
              `Draft for ${audience}, which the policy did not send:`,
              text,
              `Once it is sent, run wl rollout ${slug} --sent ${audience} --note "<where>".`,
            ])
          : []),
        ...state.sent.map(
          ({ audience, note, evidence }) => `Sent to ${audience}: ${note} (${evidence}).`,
        ),
      ].join('\n'),
    )
  return EXIT.ok
}
