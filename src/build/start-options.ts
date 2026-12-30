// What wl build start was asked for, with what the settings and the record of the build say instead.
import { attemptLimit, verifyLevel } from '../check/chosen.js'
import { requireReserved } from '../plan/reserved.js'
import { personDecides } from '../policy/decision.js'
import { roundsText } from '../review/gate.js'
import { repositoryPreferences } from '../rules/inventory.js'
import { parse } from '../shared/args.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { extendedGate } from '../state/areas/rounds.js'
import { readRun } from '../state/store.js'
import { configOrNull } from './config-commit.js'
import { type RunContext, requireApprovedSpec } from './context.js'
import { chooseSettings, committedSettings, SETTINGS_CHOICES } from './settings-choice.js'
import { START_USAGE, USAGE } from './usage.js'

const DEFAULT_LIMIT = 3

/** The options as they were typed. What they mean depends on the build, and `optionsOf` says it. */
export function startArgs(args: string[]) {
  return parse(
    args,
    {
      limit: { type: 'string' },
      'review-rounds': { type: 'string' },
      'recheck-base': { type: 'boolean' },
      update: { type: 'boolean' },
      settings: { type: 'string' },
      guide: { type: 'string' },
      json: { type: 'boolean' },
    },
    USAGE,
    true,
  )
}

type Values = ReturnType<typeof startArgs>['values']

export type StartOptions = ReturnType<typeof optionsOf>

/**
 * What this start has to do. Refuses a spec that changed since its approval, before anything is
 * touched.
 */
export function optionsOf(context: RunContext, values: Values, io: Io) {
  const { root, run } = context
  // A committed build opens again for a follow-up on its own branch, such as after a review of
  // its pull request (#76). It keeps its attempts, its limit and its commits. A spec approved
  // again after the commit, because the follow-up changed a criterion, is a follow-up too (#151).
  const reopening =
    run.phase === 'committed' ||
    run.phase === 'in review' ||
    (run.phase === 'approved' && run.commit !== null)
  requireApprovedSpec(context)
  requireReserved(context.store, run)
  const selection = values.settings as (typeof SETTINGS_CHOICES)[number] | undefined
  if (selection !== undefined && !SETTINGS_CHOICES.includes(selection))
    throw usageError('--settings takes commit, use or leave.', START_USAGE)
  const selected = chooseSettings(context, io, selection)
  const choice = selected?.choice
  const settings = choice === 'leave' && !run.branch ? committedSettings(root) : configOrNull(root)
  const preferences = repositoryPreferences(root, io.env, settings)
  // A follow-up is new work, so its attempts and its limit start afresh (#83).
  const limit =
    values.limit === undefined
      ? ((reopening ? null : run.limit) ?? attemptLimit(settings) ?? DEFAULT_LIMIT)
      : Number(values.limit)
  const attemptsUsed = reopening ? 0 : run.attempts
  const approvals = run.approvals ?? preferences.approvals.value
  const verify = run.verify ?? verifyLevel(settings)
  if (!Number.isInteger(limit) || limit < 1)
    throw usageError('--limit needs a whole number of attempts, 1 or more.', START_USAGE)
  const rounds = values['review-rounds'] === undefined ? null : Number(values['review-rounds'])
  if (rounds !== null) {
    const selectedGate = extendedGate(run)
    if (selectedGate && selectedGate === run.gate?.qa) {
      const last = readRun(context.store, run.id)
        .filter((event) => event.type === 'build.reviewed')
        .at(-1)
      personDecides(context.root, io, Date.parse(last?.at ?? '') || 0)
    }
    if (!Number.isInteger(rounds) || rounds < 1)
      throw usageError('--review-rounds needs a whole number of rounds, 1 or more.', START_USAGE)
    if (!selectedGate)
      throw new CliError(
        `${run.slug} has no minimum for its review.`,
        EXIT.refused,
        'set one before its build starts, with wl config set review-minimum <1 to 10>.',
      )
    if (!reopening && rounds <= selectedGate.used)
      throw new CliError(
        `The review of ${run.slug} already used ${roundsText(selectedGate.used)}.`,
        EXIT.refused,
        `give it more with wl build start ${run.slug} --review-rounds ${selectedGate.used + 1}.`,
      )
  }
  return {
    reopening,
    selected,
    settings,
    preferences,
    limit,
    attemptsUsed,
    approvals,
    verify,
    rounds,
  }
}
