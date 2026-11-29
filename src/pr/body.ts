// The pull request description: why the change was made, what changed, how each criterion is
// covered and what the checks proved (#32). The spec is not committed (#6), so the description
// carries it in full for the reviewer. It never claims more than wl recorded.
import type { Commit, FileChange } from '../build/changes.js'
import type { Spec } from '../plan/spec.js'
import type { RunState } from '../state/project.js'

export interface PullRequest {
  spec: Spec
  specText: string
  run: RunState
  files: FileChange[]
  others: Commit[]
}

const STATUS: Record<string, string> = {
  A: 'added',
  D: 'deleted',
  M: 'modified',
  T: 'type changed',
}

function describeFile({ path, status, insertions, deletions }: FileChange): string {
  const kind = STATUS[status] ?? 'changed'
  const lines =
    insertions === null || deletions === null
      ? 'binary'
      : [insertions ? `+${insertions}` : '', deletions ? `-${deletions}` : '']
          .filter(Boolean)
          .join(' ')
  return `- \`${path}\`: ${kind}${lines ? `, ${lines}` : ''}`
}

/** A criterion the person checks, as opposed to one a check or a command covers. */
export function checkedByPerson(criterion: string): boolean {
  return /checked by\b.*\b(the person|the reviewer|review)\b/i.test(criterion)
}

function criteria(spec: Spec): string[] {
  const all = (spec.sections.get('Acceptance criteria') ?? '')
    .split('\n')
    .filter((line) => /^\s*-\s*\[[ x]\]/i.test(line))
    .map((line) => line.replace(/^\s*-\s*\[[ x]\]\s*/i, ''))
  const forPerson = all.filter(checkedByPerson)
  const byChecks = all.filter((criterion) => !checkedByPerson(criterion))
  // Criteria covered by the checks are listed without checkboxes: wl does not verify them one by
  // one yet, so ticking them would claim more than it knows, and leaving them unticked would
  // suggest the reviewer has to.
  return [
    '## Acceptance criteria',
    ...(forPerson.length
      ? ['### For the reviewer', ...forPerson.map((criterion) => `- [ ] ${criterion}`), '']
      : []),
    ...(byChecks.length
      ? ['### Covered by the checks', ...byChecks.map((criterion) => `- ${criterion}`), '']
      : []),
  ]
}

function attempts(run: RunState): string {
  const last = run.history.at(-1)
  const failed = run.history
    .filter((attempt) => !attempt.passed)
    .map((attempt) => `Attempt ${attempt.attempt} failed: ${attempt.failing.join(', ')}.`)
  return [
    last ? `Passed on attempt ${last.attempt} of ${run.limit ?? last.attempt}.` : '',
    ...failed,
    run.baseline?.passed ? 'The base passed the same checks before the change.' : '',
  ]
    .filter(Boolean)
    .join(' ')
}

export function pullRequestBody({ spec, specText, run, files, others }: PullRequest): string {
  const checks = run.lastCheck?.checks ?? []
  return [
    run.why ?? spec.sections.get('Goal') ?? '',
    '',
    ...(run.issue ? [`Closes #${run.issue}`, ''] : []),
    ...(files.length ? ['## Changes', ...files.map(describeFile), ''] : []),
    ...criteria(spec),
    '## Checks',
    '| Check | Result |',
    '| --- | --- |',
    ...checks.map((check) => `| ${check.name} | ${check.passed ? 'passed' : 'failed'} |`),
    '',
    attempts(run),
    '',
    ...(others.length
      ? [
          '## Also on this branch',
          'These commits are not part of the approved spec:',
          ...others.map((other) => `- ${other.sha.slice(0, 7)} ${other.subject}`),
          '',
        ]
      : []),
    '<details><summary>Full spec</summary>',
    '',
    specText.trim(),
    '',
    '</details>',
    '',
  ].join('\n')
}
