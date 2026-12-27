// Everything that a pull request is opened or updated with, read before the host is asked for anything.

import { treeChanges } from '../build/changes.js'
import type { loadRun } from '../build/context.js'
import type { hostFor } from '../hosts/index.js'
import { metricOutput, readMetrics } from '../metrics/read.js'
import { requireReply } from '../person/heard.js'
import { ask, HEADLESS } from '../policy/policy.js'
import type { ReleaseLaunch } from '../release/launch.js'
import { repositoryFile } from '../rules/files.js'
import { type rulesFor, rulesPayload } from '../rules/inventory.js'
import { suggestedReviewers } from '../rules/ownership.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import type { RunState } from '../state/run-state.js'
import { readRun, readRunFile } from '../state/store.js'
import { templateFor, templateProblemLine } from '../templates/choice.js'
import { observeBeforeChange } from './before-change.js'
import { type BodyNote, CHOSEN_TEMPLATE } from './description.js'
import type { PullOptions, readGrant } from './publishable.js'
import { noteSection } from './template.js'

export interface Publication {
  io: Io
  context: ReturnType<typeof loadRun>
  values: PullOptions
  host: ReturnType<typeof hostFor>
  branch: string
  /** The commit of the build, which may have been reworded since. */
  head: string
  committedTree: string
  /** Its proof, when the policy decided. */
  policy: ReturnType<typeof readGrant>['policy']
  /** The run with the decision that is being taken, for the description. */
  withDecision: RunState
  launch: ReleaseLaunch | null
  template: string | null
  /** The template is not a file of the repository, so it is kept for the next refresh. */
  ownTemplate: boolean
  rules: ReturnType<typeof rulesFor>
  reviewers: string[]
  ownersFile?: string
  templateProblem?: string
  assertGrant: () => void
}

/** The template that the description has or will have, and why the chosen one cannot be used. */
export function chosenTemplate({ store, run, work }: ReturnType<typeof loadRun>, io: Io) {
  const choice = templateFor(work, io.env, 'pull-request')
  const opened = run.pr ? readRunFile(store, run.id, CHOSEN_TEMPLATE) : null
  // An open description keeps the shape it has. Only the repository's own file is read again.
  const settled = run.pr !== null && choice.source !== 'repository'
  const template = opened ?? (settled ? null : choice.text)
  // The work is done by now, so a template that cannot be used never keeps it from review.
  const templateProblem =
    choice.problem && !settled
      ? `${templateProblemLine('pull-request', choice)} The description uses the built-in shape.`
      : undefined
  return { template, templateProblem, ownTemplate: choice.source !== 'repository' }
}

/** Who owns the files of the build, and in which document it says so. They are only suggested. */
export function reviewersFor(
  { work, run }: ReturnType<typeof loadRun>,
  rules: ReturnType<typeof rulesFor>,
  head: string,
) {
  const ownersFile = rules.find(({ kind }) => kind === 'ownership')?.file
  const owners = ownersFile ? repositoryFile(work, ownersFile) : null
  const reviewers = owners
    ? suggestedReviewers(
        owners,
        treeChanges(work, `${run.buildCommits[0] ?? head}^`, head).files.map(({ path }) => path),
      )
    : []
  return { ownersFile, reviewers }
}

/** The person's own text for one section of the description, once their words are heard. */
export function readBodyNote({
  context,
  values,
  template,
  host,
  io,
}: Publication): BodyNote | undefined {
  const { root, store, run } = context
  if (!values.section || !values.note) return undefined
  const section = template && noteSection(template, values.section, values.note)
  if (!section)
    throw new CliError(
      'The note must name one template section and stay within its heading.',
      EXIT.refused,
      "use a unique template heading and the person's text.",
    )
  if (io.env[HEADLESS]) ask(`A ${host.change} section needs the person's words.`)
  const { heard, reply } = requireReply(readRun(store, run.id), root, io)
  if (heard === 'unknown')
    throw new CliError(
      "The client's records could not show that the person supplied the note.",
      EXIT.refused,
      'ask the person to run the command themselves.',
    )
  return { section, note: values.note, heard, ...(reply ? { replyAt: reply.at } : {}) }
}

/** What the checks and the metrics say before the change is out. */
export async function observe({
  context,
  values,
  committedTree,
  policy,
  rules,
  reviewers,
  templateProblem,
  io,
}: Publication) {
  const { run, work } = context
  const beforeChange = await observeBeforeChange(
    context,
    committedTree,
    io.env,
    Boolean(values['no-wait'] || values.update),
  )
  const metrics =
    values['no-wait'] || values.update || run.merge
      ? []
      : await readMetrics(context, { when: 'baseline', cwd: work, io })
  const observation = {
    ...(policy ? { policy } : {}),
    ...(beforeChange ? { beforeChange } : {}),
    ...metricOutput(metrics),
    ...rulesPayload(rules),
    ...(reviewers.length ? { reviewers } : {}),
    ...(templateProblem ? { templateProblem } : {}),
  }
  return { beforeChange, metrics, observation }
}

export type Observed = Awaited<ReturnType<typeof observe>>
