// The pull request description: what the spec promised and what the checks proved. The spec is
// not committed (#6), so the description carries it in full for the reviewer.
import type { Spec } from '../plan/spec.js'
import type { RunState } from '../state/project.js'

export function pullRequestBody(spec: Spec, specText: string, run: RunState): string {
  const checks = run.lastCheck?.checks ?? []
  return [
    ...(run.issue ? [`Closes #${run.issue}`, ''] : []),
    '## Goal',
    spec.sections.get('Goal') ?? '',
    '',
    '## Acceptance criteria',
    spec.sections.get('Acceptance criteria') ?? '',
    '',
    '## Checks',
    '| Check | Result |',
    '| --- | --- |',
    ...checks.map((check) => `| ${check.name} | ${check.passed ? 'passed' : 'failed'} |`),
    '',
    `Passed on attempt ${run.lastCheck?.attempt ?? '?'} of ${run.limit ?? '?'}.`,
    '',
    '<details><summary>Full spec</summary>',
    '',
    specText.trim(),
    '',
    '</details>',
    '',
  ].join('\n')
}
