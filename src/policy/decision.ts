// Apply the same grant and evidence rules before every delegated decision (#338).
import type { RunContext } from '../build/context.js'
import type { Io } from '../cli/io.js'
import { criterionLines } from '../plan/criteria.js'
import type { Spec } from '../plan/spec.js'
import { defaultBranch, git } from '../shared/git.js'
import { markdownSection } from '../shared/markdown-headings.js'
import { checkedTree } from '../state/project.js'
import { readRun } from '../state/store.js'
import {
  activePolicy,
  applyBudget,
  ask,
  type Point,
  type Policy,
  type PolicyDecision,
  restrictions,
} from './policy.js'

const MINIMUM: Record<Point, number> = { spec: 0, result: 1, ready: 3, integrate: 4 }
export function actor(value: string | undefined) {
  if (value !== undefined && value !== 'policy')
    ask('Use --by policy only for a delegated decision.')
  return value === 'policy'
}

export function authorize(context: RunContext, io: Io, point: Point | 'draft' | 'build') {
  const { root, run, store, work } = context
  const policy = activePolicy(store, root)
  const endpoint = ['planned', 'built', 'draft', 'ready', 'integrated'].indexOf(policy.until)
  const needed = point === 'build' ? 1 : point === 'draft' ? 2 : MINIMUM[point]
  if (point !== 'build' && point !== 'draft' && !policy.points.includes(point))
    ask(`The policy does not cover ${point}.`)
  if (endpoint < needed) ask(`The policy endpoint is ${policy.until}.`)
  if (run.kind !== 'change' || !policy.kinds.includes(run.workType))
    ask(`The policy does not cover ${run.workType} ${run.kind} work.`)
  const approval = [
    restrictions(root, io.env).approval,
    ...(work !== root ? [restrictions(work, io.env).approval] : []),
  ].find(
    (rule) =>
      rule && (point === 'spec' || (point === 'result' && rule.value === 'spec-and-result')),
  )
  if (approval) ask(`${approval.file} requires the person's approval at ${point}.`)
  if (run.history.length > policy.attempts) ask(`The policy allows ${policy.attempts} attempts.`)
  applyBudget(policy, store, io.env, run)
  return policy
}

export const proof = (policy: Policy, point: Point, evidence: string): PolicyDecision => ({
  id: policy.id,
  point,
  heard: 'policy',
  evidence,
})

export function specEvidence(context: RunContext, spec: Spec, fingerprint: string) {
  const { run, store } = context
  const item = run.tracker
  if (!item) return ask('The spec did not start from a tracker item authorized by the person.')
  if (
    spec.sections.get('Open questions')?.trim() &&
    !/^(?:none\.?|n\/a(?:\s*—.*)?)$/i.test(spec.sections.get('Open questions')?.trim() ?? '')
  )
    ask('The spec still has open questions.')
  const shown = readRun(store, run.id)
    .reverse()
    .find((event) => event.type === 'plan.checked' && event.approvalHash)
  if (shown?.type !== 'plan.checked' || shown.approvalHash !== fingerprint)
    ask('The current spec was not shown by wl plan check.')
  // Require the tracker's written criteria in the spec. The grant cannot infer equivalent intent.
  const text = markdownSection(item.body, 'Acceptance criteria') ?? item.body
  const criteria = criterionLines(text).map(normalizedCriterion)
  const planned = criterionLines(spec.sections.get('Acceptance criteria') ?? '').map(
    normalizedCriterion,
  )
  if (!criteria.length || criteria.some((line) => !planned.includes(line)))
    ask('The spec does not preserve the tracker item’s written acceptance criteria.')
  return `Checked spec ${fingerprint} for tracker item ${item.id}.`
}

const normalizedCriterion = (line: string) =>
  line
    .replace(/\s+[—-]\s+checked by .+$/i, '')
    .replace(/`/g, '')
    .trim()
    .replace(/\s+/g, ' ')

export function checkedDiff(context: RunContext, io: Io, policy: Policy, tree: string) {
  const { root, work, run } = context
  const base = run.base ?? defaultBranch(root)
  const rows = git(work, ['diff', '--no-renames', '--numstat', '-z', base, tree])
    .split('\0')
    .filter(Boolean)
  const forbidden = [
    '.git',
    '.wholeloop',
    ...policy.forbid,
    ...restrictions(root, io.env).documents.flatMap(({ paths }) => paths),
    ...(work === root ? [] : restrictions(work, io.env).documents.flatMap(({ paths }) => paths)),
  ]
  const includes = (rule: string, path: string) =>
    rule === '.' || path === rule || path.startsWith(`${rule}/`)
  let lines = 0
  for (const row of rows) {
    const [added, deleted, ...name] = row.split('\t')
    const path = name.join('\t')
    if (
      !policy.paths.some((rule) => includes(rule, path)) ||
      forbidden.some((rule) => includes(rule, path))
    )
      ask(`The policy does not allow changes to ${path}.`)
    if (added === '-' || deleted === '-')
      ask(`The policy cannot measure the binary diff for ${path}.`)
    lines += Number(added) + Number(deleted)
  }
  if (lines > policy.maxDiff)
    ask(`The diff is ${lines} lines and the policy allows ${policy.maxDiff}.`)
}

export function reviewedTree(run: RunContext['run'], tree: string) {
  if (
    !run.lastCheck?.passed ||
    !checkedTree(run.lastCheck, tree) ||
    run.lastCheck.criteria?.some(({ status }) => status !== 'passed')
  )
    ask('The current result needs passing checks and verified criteria.')
  if (run.review?.tree !== tree || run.review.findings.length)
    ask('The checked tree needs a recorded review with no open finding.')
  return `Passing attempt ${run.lastCheck?.attempt} and clear review for tree ${tree}.`
}

export const decisionLine = ({ id, point, evidence }: PolicyDecision) =>
  `${point} decided by policy ${id}. ${evidence}`
