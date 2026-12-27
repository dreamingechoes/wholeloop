// What the invented task of a trial asks for, and the plan that the script writes for it (#688). The plan
// has what the grant decides about: steps when it moves a flag, and measures when it says what to keep.
import type { Policy } from '../policy/policy.js'
import * as tour from '../tour/project.js'

export const TASK = {
  id: tour.TASK.id,
  title: tour.TASK.title,
  slug: 'titles-keep-repeated-spaces',
  body: tour.TASK.body,
  url: tour.TASK.url,
}

/** One check that the builder does not see, in the form that wl reads. */
export const RESERVED = `### A title with nothing but spaces ends up empty
Command: node reserved/blank.cjs
File: blank.cjs
\`\`\`\`text
const assert = require('node:assert/strict')
assert.equal(require('../titles.js')('   '), '')
\`\`\`\`
`

export const SUMMARY = `A title kept the repeated spaces that somebody pasted.

## What changes
- Several spaces become **one**, and the ends are trimmed.

## How to try it
1. Run \`node --test\`.
`

/**
 * The invented change needs this much. A grant with less is tried with this, because a small limit is
 * about how large the work of the person is and not about what the policy does.
 */
export const LIMIT_LEAST = { maxDiff: 30, runs: 2, tokens: 1000, seconds: 600 }

/** The percentages of the plan: one that the grant covers, its limit, and what is beyond it. */
export const stepsUpTo = (limit: number): number[] => [
  ...new Set([Math.max(1, Math.floor(limit / 2)), limit, 100]),
]

const CRITERIA = [
  '- [ ] Several spaces become one — checked by test "several spaces become one"',
  '- [ ] The ends of a title are trimmed — checked by test "the ends are trimmed"',
]
const MEASURES = `## Measurement plan
| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| signups | adoption | unverified — before the change | at least 5 | metric.signups | one day | close after a day |
| errors | guardrail | unverified — before the change | at most 5% | metric.errors | one day | close after a day |

Checkpoints: D+1
`

const rollout = ({ flag, limit }: { flag: string; limit: number }) => {
  const exit = 'Errors are low — checked by metric "errors" at most 5%'
  const steps = stepsUpTo(limit)
  const rows = steps.map((step, index) =>
    index === steps.length - 1 && index
      ? `| ${step}% | always | always | none |`
      : `| ${step}% | always | ${exit} | none |`,
  )
  return `## Rollout
Flag: ${flag}

| Exposure | Entry | Exit | Rollback |
| --- | --- | --- | --- |
${rows.join('\n')}
`
}

/** The plan, with only the parts that a situation needs. */
export function specOf(
  grant: Pick<Policy, 'expose'>,
  has: { rollout?: boolean; measures?: boolean; criteria?: number } = {},
): string {
  const flag = has.rollout ? grant.expose?.flags[0] : undefined
  return [
    `---\nslug: ${TASK.slug}\nstatus: draft\n---`,
    '# Collapse repeated spaces in titles\n',
    '## Goal\nA title never has two spaces in a row, so nobody has to correct it by hand.\n',
    '## Context\ntitles.js returns the title as it was written.\n',
    `## Acceptance criteria\n${CRITERIA.slice(0, has.criteria).join('\n')}\n`,
    '## Out of scope\n- Tabs.\n',
    ...(has.measures || flag ? [MEASURES] : []),
    ...(flag ? [rollout(flag)] : []),
    '## Checks\nnode --test\n',
    '## Open questions\n',
  ].join('\n')
}
