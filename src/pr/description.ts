// The description of a pull request: written from the build, and written again without losing what people edited.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { attentionBetween, otherCommits, treeChanges } from '../build/changes.js'
import { settingsDescription } from '../build/settings-commit.js'
import { sharedSettings } from '../build/shared-settings.js'
import { CONFIG_PATH } from '../check/config.js'
import { reviewTurns } from '../cost/angles.js'
import { hostFor } from '../hosts/index.js'
import { trackerReference } from '../plan/issue.js'
import { reservedResults } from '../plan/reserved.js'
import { parseSpec } from '../plan/spec.js'
import { publishedReference } from '../publication/reference.js'
import { type ReleaseLaunch, readLaunch } from '../release/launch.js'
import { withAcceptanceNotices } from '../review/qa-report.js'
import { choiceName } from '../run/choice.js'
import { CliError, EXIT } from '../shared/errors.js'
import { git } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { markdownSection } from '../shared/markdown-headings.js'
import type { Heard, RehearsalResult } from '../state/events.js'
import { readQa } from '../state/qa.js'
import { readReviews } from '../state/reviews.js'
import type { RunState } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { readRunFile, writeRunFile } from '../state/store.js'
import { pullRequestBody } from './body.js'
import { acceptanceTable, workTable } from './recorded.js'
import { SUMMARY } from './summary.js'
import { fillTemplate, preserveTemplateEdits, type SectionNote } from './template.js'

/**
 * The description as `wl` wrote it the last time. What is different in the pull request was written
 * by a person.
 */
export const GENERATED_BODY = 'pr-generated.md'

/** The chosen template a description was opened with, so its later refreshes keep that shape. */
export const CHOSEN_TEMPLATE = 'pr-template.md'

export type BodyNote = SectionNote & { heard: Heard; replyAt?: string }

/** The description of the build's pull request, from the base to the latest build commit. */
export function buildBody(
  root: string,
  store: string,
  run: RunState,
  head: string,
  beforeChange: RehearsalResult[] | undefined,
  launch: ReleaseLaunch | null,
  template: string | null,
  env: NodeJS.ProcessEnv,
): string {
  const specText = readRunFile(store, run.id, 'spec.md') ?? ''
  const first = run.buildCommits[0] ?? head
  const build = { ...run, commit: head }
  const subject = (sha: string) => git(root, ['log', '-1', '--format=%s', sha])
  const spec = parseSpec(specText)
  const from = `${first}^`
  const { files } = treeChanges(root, from, head)
  const turns = run.headless?.turns ?? []
  const replacements = new Set<string>()
  for (const turn of [...turns, ...reviewTurns(readReviews(store, root), turns, [], run)]) {
    // QA has its own tree-bound receipt below. A previous report may have
    // read a different build, even if it belongs to the same run.
    if (!turn.insteadOf || !turn.client || turn.review?.startsWith('qa-')) continue
    const role = turn.reserves
      ? 'reserved checks'
      : `${turn.step} ${turn.refutes ? 'second look at ' : ''}${turn.angle ?? 'review'}`
    const actual = choiceName({ client: turn.client, model: turn.model ?? null })
    replacements.add(`${role}: ${actual} instead of ${choiceName(turn.insteadOf)}`)
  }
  for (const turn of run.reserveCosts ?? [])
    if (turn.insteadOf)
      replacements.add(
        `reserved checks: ${choiceName(turn)} instead of ${choiceName(turn.insteadOf)}`,
      )
  const body = pullRequestBody({
    replacements: [...replacements],
    spec,
    specText,
    run: build,
    trackerReference:
      trackerReference(root, env, run.tracker) ??
      (run.partOf ? publishedReference(run, listRuns(store, { repo: root })) : undefined),
    beforeChange,
    launch,
    summary: readRunFile(store, run.id, SUMMARY),
    reserved: reservedResults(store, run),
    files,
    others: otherCommits(root, build, head),
    attention: attentionBetween(root, { from, to: head, files }, specText),
    setup: setupCommits(root, run.setupCommits, head),
    shared: run.setupCommits.flatMap((sha) =>
      sharedSettings(root, run, sha, listRuns(store, { repo: root })),
    ),
    followUps: run.buildCommits.slice(1).map((sha) => ({ sha, subject: subject(sha) })),
  })
  const behaviour = [spec.sections.get('Goal'), markdownSection(specText, 'Visible changes')]
    .filter(Boolean)
    .join('\n\n')
  const generated = [template ? fillTemplate(template, body, behaviour) : body, workTable(run)]
    .filter(Boolean)
    .join('\n\n')
  const readings = readQa(store, root)
    .reverse()
    .filter((item) => item.target === `run:${run.slug}`)
  if (!readings.length) return generated
  const tree = git(root, ['rev-parse', `${head}^{tree}`])
  const report = readings.find(
    (item) =>
      item.tree === tree &&
      item.report &&
      (!run.gate?.qa || run.gate.qa.reviews.at(-1)?.review === item.id),
  )?.report
  const waiver = run.gate?.qa?.accepted
  if (!report) return generated
  const accepted = waiver?.tree === tree && waiver.review === report.id
  const decision = accepted
    ? `## Acceptance decision\n\nAccepted by the person: ${waiver.note}`
    : ''
  const documented = [generated, decision, acceptanceTable(report, accepted)]
    .filter(Boolean)
    .join('\n\n')
  return withAcceptanceNotices(documented, report)
}

/**
 * Write the description again and send it. The sections of the team that somebody edited stay as
 * they are.
 */
export function refreshBody(
  root: string,
  store: string,
  run: RunState,
  head: string,
  open: { url: string; number: number; body?: string },
  io: Io,
  beforeChange: RehearsalResult[] | undefined,
  launch: ReleaseLaunch | null,
  template: string | null,
  note?: BodyNote,
): string {
  const host = hostFor(root, io.env, open.url)
  const dir = mkdtempSync(join(tmpdir(), 'wl-pr-'))
  const generated = buildBody(
    root,
    store,
    run,
    head,
    beforeChange,
    readLaunch(open.body ?? null) ?? launch,
    template,
    io.env,
  )
  const body = template
    ? preserveTemplateEdits(
        template,
        generated,
        open.body ?? '',
        readRunFile(store, run.id, GENERATED_BODY),
        note,
      )
    : generated
  try {
    const bodyFile = join(dir, 'body.md')
    writeFileSync(bodyFile, body)
    host.editBody(open.number, bodyFile)
    // Store the generated version, not the merged text: the person's edits must still differ
    // from this comparison copy during the next refresh.
    writeRunFile(store, run.id, GENERATED_BODY, generated)
  } catch (error) {
    const detail = String((error as { stderr?: unknown }).stderr ?? '').trim()
    throw new CliError(
      `${host.cli} could not update the description of ${open.url}${detail ? `: ${detail}` : '.'}`,
      EXIT.refused,
      `wl pr ${run.slug} --update, once the cause is fixed.`,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  return body
}

/** The setup commits wl made that are still on the branch, with their subjects. */
function setupCommits(root: string, shas: string[], head: string) {
  return shas.flatMap((sha) => {
    try {
      git(root, ['merge-base', '--is-ancestor', sha, head])
      const configAt = (revision: string) => {
        try {
          return JSON.parse(git(root, ['show', `${revision}:${CONFIG_PATH}`])) as Record<
            string,
            unknown
          >
        } catch {
          return null
        }
      }
      return [
        {
          sha,
          subject: git(root, ['log', '-1', '--format=%s', sha]),
          description: settingsDescription(configAt(`${sha}^`), configAt(sha) ?? {}),
        },
      ]
    } catch {
      return []
    }
  })
}
