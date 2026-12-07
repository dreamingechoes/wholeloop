// Release notes built only from what wl recorded (#89): the why, the goal, what was verified and
// what was left to the person, never a summary written from memory. Pure, so the text is tested.
import type { Commit } from '../build/changes.js'
import type { Spec } from '../plan/spec.js'
import type { RunState } from '../state/project.js'

export interface ReleaseInput {
  title: string
  spec: Spec
  run: RunState
  url: string
  merge: { commit: string; at: string }
  followUps: Commit[]
  /** The released change this one iterates on or removes (#97), as its own notes named it. */
  earlier?: { title: string; commit: string | null; decision: 'iterate' | 'remove' } | null
}

export function releaseNotes({
  title,
  spec,
  run,
  url,
  merge,
  followUps,
  earlier,
}: ReleaseInput): string {
  const criteria = run.lastCheck?.criteria ?? []
  const verified = criteria.filter((criterion) => criterion.status === 'passed')
  const open = criteria.filter((criterion) => criterion.status !== 'passed')
  const list = (items: typeof criteria) => items.map((item) => `- ${item.text} — ${item.evidence}`)
  return [
    `# ${title}`,
    '',
    ...(earlier
      ? [
          `${earlier.decision === 'iterate' ? 'Iterates on' : 'Removes'} ${earlier.title}${earlier.commit ? `, merged as ${earlier.commit.slice(0, 7)}` : ''}.`,
          '',
        ]
      : []),
    run.why ?? spec.sections.get('Goal') ?? '',
    '',
    `Merged as ${merge.commit.slice(0, 7)} on ${merge.at.slice(0, 10)}: ${url}${run.issue ? `. Closes #${run.issue}.` : ''}`,
    '',
    '## What changes',
    spec.sections.get('Goal') ?? '',
    '',
    ...(verified.length ? ['## Verified by wl', ...list(verified), ''] : []),
    ...(open.length ? ['## Left to the person', ...list(open), ''] : []),
    ...(followUps.length
      ? [
          '## Follow-ups',
          ...followUps.map((commit) => `- ${commit.sha.slice(0, 7)} ${commit.subject}`),
          '',
        ]
      : []),
    `Approvals: ${run.approvals ?? 'spec-and-result'}. Verify: ${run.verify ?? 'standard'}.`,
    '',
  ].join('\n')
}
