// Reads the record of one change as somebody without it would ask for it (#685). It decides nothing and
// changes no record. What the record does not say goes into `unknown`, never into a kinder sentence.
import { readOutput } from '../../build/check-output.js'
import { hostFor } from '../../hosts/index.js'
import { addCheckpointProgress, checkpointPlan } from '../../learn/checkpoints.js'
import { writtenFile } from '../../plan/document.js'
import { reservedResults, UNREAD } from '../../plan/reserved.js'
import { parseSpec } from '../../plan/spec.js'
import { rolloutLine } from '../../rollout/state.js'
import { choiceName, sameModel } from '../../run/choice.js'
import { differences, seenLine } from '../../seen/words.js'
import { CliError, EXIT } from '../../shared/errors.js'
import { git, treeOf } from '../../shared/git.js'
import type { RunEvent } from '../../state/events.js'
import { RunLogs } from '../../state/kept-runs.js'
import { checkedTree, type RunState } from '../../state/run-state.js'
import { listRuns } from '../../state/runs.js'
import { type InvalidEvent, readRunFile } from '../../state/store.js'
import { VERSION } from '../../version.js'
import { costOf } from '../costs.js'
import { titleOf } from '../entry.js'
import { resultOf } from '../results.js'
import { cleaner, ownNames } from './clean.js'
import { criteriaOf } from './criteria.js'
import { decisionsOf } from './decisions.js'
import { proofFiles } from './files.js'
import { notesOf } from './notes.js'
import type { Proof, ProofReview } from './report.js'

const commitOf = ({ commit, merge, outside }: RunState) =>
  commit ?? merge?.head ?? outside?.change?.commit ?? merge?.commit ?? null

/** Where the change starts. What a merge of its base brought is not part of it. */
function startOf(root: string, run: RunState, events: readonly RunEvent[], commit: string) {
  const merged = events.filter((event) => event.type === 'build.updating').at(-1)
  const start =
    merged?.type === 'build.updating' ? merged.base : `${run.buildCommits[0] ?? commit}^`
  return git(root, ['rev-parse', `${start}^{commit}`])
}

/**
 * The state with the check of the committed files. A build that was opened again has a later one, which
 * says nothing about the commit that somebody has.
 */
function onCommit(run: RunState, events: readonly RunEvent[], tree: string | null): RunState {
  if (!tree || (run.lastCheck?.passed && checkedTree(run.lastCheck, tree))) return run
  const check = events
    .filter((event) => event.type === 'check.recorded')
    .filter((event) => event.passed && checkedTree(event, tree))
    .at(-1)
  return check ? { ...run, lastCheck: { ...check, criteria: check.criteria ?? null } } : run
}

function reviewOf(run: RunState, tree: string | null): ProofReview | undefined {
  const { gate, headless, review } = run
  const asked = gate?.reviews.at(-1)
  const plain = run.modelReviews?.at(-1)
  const turns = headless?.turns ?? []
  const named = turns.flatMap(({ client, model = null, step, review, reserves }) =>
    client && step === 'build' && !reserves ? [{ client, model, review }] : [],
  )
  const builders = named.filter(({ review }) => !review)
  const readers = asked
    ? asked.scores.map(({ client, model }) => ({ client, model }))
    : named.filter(({ review }) => review && review === plain?.id)
  const seen = review && review.tree === tree ? review : undefined
  if (!asked && !plain && !seen) return undefined
  return {
    ...(asked ? { passed: asked.passed } : {}),
    rounds: gate?.reviews.length ?? run.modelReviews?.length ?? 0,
    angles: asked
      ? asked.scores.map((score) => ({
          ...{ angle: score.angle, score: score.score, minimum: score.minimum },
          by: choiceName(score),
        }))
      : (plain?.scores ?? []).map(({ angle, score }) => ({ angle, score })),
    reader:
      !builders.length || !readers.length
        ? 'not known'
        : readers.some((reader) => builders.some((builder) => sameModel(reader, builder)))
          ? 'the model that built it'
          : 'another model',
    ...(builders.length ? { builder: [...new Set(builders.map(choiceName))] } : {}),
    ...(seen
      ? { person: seen.findings.length ? 'something to correct' : 'nothing to correct' }
      : {}),
  }
}

function afterOf(store: string, run: RunState, title: string): Proof['after'] {
  const { merge, policyMerge, integrated, learned } = run
  const rollout = rolloutLine(run)
  const result = resultOf(run, {
    ...{ project: '', title },
    plan: checkpointPlan(store, run).plan.metrics,
  })
  const pipeline = policyMerge?.pipeline
  const said = [
    ...(integrated ? [`It is in ${integrated.branch} as ${integrated.commit.slice(0, 7)}.`] : []),
    ...(merge ? [`Merged on ${merge.at.slice(0, 10)} as ${merge.commit.slice(0, 7)}.`] : []),
    ...(pipeline
      ? [
          pipeline === 'absent'
            ? 'No pipeline ran after the merge.'
            : `The pipeline ${pipeline} after the merge.`,
        ]
      : []),
    ...(policyMerge?.revert?.commit ? ['The merge was taken back.'] : []),
    ...(run.deploymentPending ? ['Its deployment has not ended.'] : []),
    ...(rollout ? [`${rollout}.`.replace('..', '.')] : []),
  ]
  if (!said.length && !result && !learned) return undefined
  return {
    said,
    ...(result
      ? // Where a number was read can be the address of something that only this team reaches.
        {
          result: {
            ...result,
            metrics: result.metrics.map(({ evidence: _, ...metric }) => metric),
          },
        }
      : {}),
    ...(learned ? { decision: learned.decision } : {}),
  }
}

interface ProofGiven {
  store: string
  env: NodeJS.ProcessEnv
  now: number
  /** Also the end of what each check printed. */
  output?: boolean
}

/** The proof of one change. Refuses work that has no commit. */
export function readProof(id: string, { store, env, now, output = false }: ProofGiven): Proof {
  const events = new RunLogs(store)
  const invalidEvents: InvalidEvent[] = []
  const runs = addCheckpointProgress(
    store,
    listRuns(store, { events, invalidEvents, unreadable: [] }),
  )
  const found = runs.find((run) => run.id === id)
  if (!found) throw new Error(`There is no record of ${id}.`)
  const log = events.get(id)
  const { slug, repo: root } = found
  if (found.kind !== 'change')
    throw new CliError(
      `${slug} is ${found.kind === 'initiative' ? 'an initiative' : `a ${found.kind}`}, and only a change has a commit to prove.`,
      EXIT.refused,
      `name one of its changes, or see it with wl view ${slug}.`,
    )
  const commit = commitOf(found)
  if (!commit)
    throw new CliError(
      `${slug} has nothing committed, so there is nothing to prove.`,
      EXIT.refused,
      `see where it is with wl view ${slug}.`,
    )
  const unknown: string[] = []
  let tree = found.committedTree
  let files: Proof['files'] = []
  let range: { from: string; to: string } | null = null
  try {
    tree ??= treeOf(root, commit)
    range = { from: startOf(root, found, log, commit), to: commit }
    files = proofFiles(root, range.from, range.to)
  } catch {
    range = null
    unknown.push('The repository does not have its commits now, so its files are not listed.')
  }
  const run = onCommit(found, log, tree)
  const checked = Boolean(tree && run.lastCheck?.passed && checkedTree(run.lastCheck, tree))
  const checkedAt = checked
    ? log.filter((event) => event.type === 'check.recorded' && event.passed).at(-1)?.at
    : undefined
  const merged = (run.merge ?? run.policyMerge ?? run.integrated)?.commit
  const text = readRunFile(store, id, writtenFile(run)) ?? ''
  const spec = parseSpec(text)
  if (run.outside)
    unknown.push('It was not planned or built with wl, so it has no recorded criteria or review.')
  else if (!text) unknown.push('The text of its plan was not kept.')
  if (!run.outside && !checked)
    unknown.push(
      run.lastCheck
        ? 'The last recorded checks are not of the files of this commit.'
        : 'No check of it was recorded.',
    )
  if (run.lastCheck && !run.lastCheck.criteria)
    unknown.push('An earlier version recorded its checks, without a result for each criterion.')
  if (run.phase === 'building' || run.phase === 'blocked')
    unknown.push('It was opened again after this commit, and what came later is not here.')
  const lines = invalidEvents.filter((event) => event.run === id).length
  if (lines)
    unknown.push(`${lines === 1 ? 'One line' : `${lines} lines`} of its record cannot be read.`)

  const title = titleOf(run, log, text)
  const review = reviewOf(run, tree)
  if (!review && !run.outside) unknown.push('No review of it was recorded.')
  if (review?.reader === 'not known')
    unknown.push('Its record does not say which model built it and which one read it.')
  const kept = readOutput(store, id)
  const printed =
    kept && tree && checkedTree(run.lastCheck ?? { tree: '' }, kept.tree) ? kept : null
  const outputs = printed?.checks.filter(({ output }) => output) ?? []
  if (output && !outputs.length) unknown.push('What its checks printed was not kept.')
  const reserved = reservedResults(store, run)
  const cost = costOf(
    store,
    { run: found, events: log },
    runs.filter(({ repo }) => repo === root).map((run) => ({ run, events: events.get(run.id) })),
    env,
  )
  if (cost.reason) unknown.push(`Its cost is ${cost.state}: ${cost.reason.replace(/\.$/, '')}.`)
  const after = afterOf(store, run, title)
  const asked = spec.sections.get('Goal')?.trim() || run.outside?.purpose
  const checks: Proof['checks'] = (run.outside?.branch?.checks ?? run.lastCheck?.checks ?? []).map(
    (check) => {
      const own = output && outputs.find(({ name }) => name === check.name)?.output
      return {
        ...{ name: check.name, passed: check.passed },
        ...('location' in check && check.location ? { location: check.location } : {}),
        ...(own ? { output: own } : {}),
      }
    },
  )
  const decisions = decisionsOf({ root, store, run, events: log }, unknown)
  const different = differences([run]).map(({ seen }) => seenLine(seen))
  const notes = notesOf({ root, run, spec, text }, range, unknown)
  const clean = cleaner(ownNames(root, run.worktree, env), env)
  const proof = clean.walk({
    ...{ wl: VERSION, written: new Date(now).toISOString(), recorded: log.at(-1)?.at ?? '' },
    ...{ run: id, slug, title, kind: run.workType, commit, tree, checked },
    ...(checkedAt ? { checkedAt } : {}),
    ...(merged ? { merged } : {}),
    ...(run.pr ? { request: { name: requestName(root, env), number: run.pr.number } } : {}),
    ...(asked ? { asked } : {}),
    criteria: run.outside ? [] : criteriaOf(run, spec.sections.get('Acceptance criteria') ?? ''),
    checks,
    ...(reserved.length
      ? {
          reserved: reserved.map(({ text, ...rest }) => ({ rule: text, ...rest })),
          ...(run.reserved?.by ? { reservedNote: UNREAD } : {}),
        }
      : {}),
    notes,
    ...(different.length ? { different } : {}),
    ...(review ? { review } : {}),
    decisions,
    ...(after ? { after } : {}),
    ...{ files, cost, unknown },
  } satisfies Omit<Proof, 'left'>)
  return { ...proof, left: { ...clean.left, outputs: output ? 0 : outputs.length } }
}

function requestName(root: string, env: NodeJS.ProcessEnv): string {
  try {
    return hostFor(root, env).change
  } catch {
    return 'pull request'
  }
}
