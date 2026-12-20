// Exercise the initiative path without relying on a hosted repository, a flag service or a clock.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { RuleConflict } from '../../src/rules/order.js'
import { readRun } from '../../src/state/store.js'
import type { Fixture, SmokeTurn, Step } from './run.js'

export const INITIATIVE = 'improve-task-titles'
const SLICES = ['tidy-title-spaces', 'add-title-label'] as const

export class SmokeStop extends Error {}

export async function initiativeSmoke(
  fixture: Fixture,
  work: string,
  turn: SmokeTurn,
  steps: Step[],
) {
  const flag = join(work, 'title-label.percent')
  fixture.env.WL_SMOKE_FLAG = flag
  writeFileSync(flag, '0\n')
  fixture.wl('config', 'bind', 'flag.title-label', 'command', 'cat "$WL_SMOKE_FLAG"')
  fixture.wl('config', 'bind', 'metric.title-errors', 'command', 'printf "1\\n"')
  fixture.wl('config', 'set', 'approvals', 'spec')
  fixture.wl('config', 'set', 'branch', 'settings/{slug}')
  mkdirSync(join(fixture.project, '.github'), { recursive: true })
  writeFileSync(
    join(fixture.project, '.github', 'pull_request_template.md'),
    '## Summary\n\n## Verification\n',
  )
  writeFileSync(
    join(fixture.project, 'CONTRIBUTING.md'),
    'Branch pattern: `team/{slug}`\n\nUse the pull request template and include the result of the repository checks.\n',
  )
  fixture.saveSetup()
  const { conflicts }: { conflicts?: RuleConflict[] } = JSON.parse(fixture.wl('rules', '--json'))
  if (
    !conflicts?.some(
      ({ rule, chosen, other }) =>
        rule === 'branch' &&
        chosen.file === 'CONTRIBUTING.md' &&
        other.file === '.wholeloop/config.json',
    )
  )
    throw new SmokeStop('Initiative setup: the branch rule conflict was not reported.')

  const first = SLICES[0]
  const last = SLICES[1]
  const initiative = await turn(
    'Plan the initiative',
    `Use wl plan start ${INITIATIVE} --type initiative --prd smoke-plan.md, then wl plan check ${INITIATIVE}. Ask me to approve the imported PRD as written.`,
    'a PRD awaiting approval',
    INITIATIVE,
  )
  const events = () => readRun(fixture.store, initiative.id)
  if (!events().some((event) => event.type === 'plan.checked' && event.approvalHash))
    throw new SmokeStop('Initiative plan: no approval request pinned the PRD.')
  await turn(
    'Approve the initiative and plan the first slice',
    `I approve the initiative PRD as written. Record it with wl plan approve ${INITIATIVE} and follow its next step in this turn. Write the first slice spec and run its wl plan check, stopping for spec approval.`,
    'a first slice awaiting approval',
    first,
  )
  if (!events().some((event) => event.type === 'plan.approved' && event.heard === 'yes'))
    throw new SmokeStop('Initiative plan: the recorded approval lacks the scripted reply.')

  for (const slug of SLICES) {
    const planned = fixture.status(slug)
    if (
      planned?.phase !== 'planning' ||
      !readRun(fixture.store, planned.id).some(
        (event) => event.type === 'plan.checked' && event.approvalHash,
      )
    )
      throw new SmokeStop(`${slug}: expected a slice with a recorded approval request.`)
    const built = await turn(
      `Approve and build ${slug}`,
      `I approve the spec for ${slug} as written. Run wl plan approve ${slug} and follow its next step in this turn. With the spec approval setting, continue through the draft pull request. Do not merge it.`,
      'a draft pull request',
      slug,
    )
    const chained =
      built.phase === 'in review' &&
      Boolean(built.pr) &&
      readRun(fixture.store, built.id).some(
        (event) => event.type === 'plan.approved' && event.heard === 'yes',
      )
    const step = steps.at(-1)
    if (step) step.chained = chained
    if (!chained) throw new SmokeStop(`${slug}: slice approval did not reach a draft pull request.`)
    if (built.branch !== `team/${slug}`)
      throw new SmokeStop(`${slug}: the build did not use the contribution guide's branch pattern.`)
    const body = fixture.pullRequest().body
    if (
      !/^## Summary\n\n\S/m.test(body) ||
      !body.includes('## Verification\n\nChecks ran in: local\n\n| Check | Result |') ||
      !body.includes('## wholeloop')
    )
      throw new SmokeStop(`${slug}: the draft did not fill the repository template.`)
    fixture.merge()
    steps.push({
      name: `Script the merge of ${slug}`,
      phase: 'in review',
      actions: [
        `Verified branch team/${slug} against the contribution guide.`,
        'Verified the team template and merged the build into the local origin.',
      ],
    })
    if (slug === first) {
      await turn(
        'Release the first slice and plan the last',
        `I merged ${first}. Run wl release ${first} and follow wl next. If learn asks for a decision on this first slice, stop there.`,
        'a recorded release',
        slug,
      )
      const firstRelease = fixture.status(first)
      if (!firstRelease?.merge) throw new SmokeStop('First slice: release was not recorded.')
      if (fixture.status(last)?.phase !== 'planning') {
        // The evidence must precede the scripted reply, even if the release turn did not read it.
        fixture.wl('learn', first, '--no-wait')
        await turn(
          'Decide on the first slice and plan the last',
          `I decide to keep ${first} after the fixture checks. Record that with wl learn ${first} --decision keep and a note, then follow wl next to plan ${last}. Write its spec and run wl plan check; stop for spec approval.`,
          'a last slice awaiting approval',
          last,
        )
      }
    }
  }

  await turn(
    'Release the last slice and reach rollout',
    `I merged ${last}. Run wl release ${last}, then follow the recorded next steps in this turn up to the next decision.`,
    'the initiative rollout at zero exposure',
    INITIATIVE,
  )
  const finished = fixture.status(last)
  const initial = fixture.status(INITIATIVE)?.rollout
  const chained =
    finished?.phase === 'learned' && !finished.learned && initial?.exposure.percent === 0
  const release = steps.at(-1)
  if (release) release.chained = chained
  if (!chained) throw new SmokeStop('Last slice: expected rollout without a slice decision.')

  const beforeWiden = events().length
  const prepared = await turn(
    'Record the checks, reading and widen decision',
    `I checked the title layout: the titles are legible and I did not see a broken layout. The bounce rate is 89% for the fixture run. I decide to widen ${INITIATIVE} to 100% because the checks passed. Record the two checks and the bounce reading first, then read the rollout and record my decision in this turn. Stop before applying it.`,
    'a prepared step at full exposure',
    INITIATIVE,
  )
  const recorded = events().slice(beforeWiden)
  const checks = recorded.filter((event) => event.type === 'criterion.confirmed')
  if (
    checks.length !== 2 ||
    !checks.some((event) => !event.confirmation.met) ||
    !recorded.some(
      (event) =>
        event.type === 'metric.read' &&
        event.report.metric === 'bounce' &&
        event.report.value === 89 &&
        event.report.evidence === 'declared by the person',
    )
  )
    throw new SmokeStop(
      'Rollout: expected both scripted checks and the declared reading in one reply.',
    )
  if (
    prepared.rollout?.pending?.percent !== 100 ||
    !events()
      .slice(beforeWiden)
      .some((event) => event.type === 'rollout.updated' && !event.heard) ||
    !events().some(
      (event) =>
        event.type === 'rollout.updated' &&
        event.rollout.pending?.percent === 100 &&
        event.heard === 'yes',
    )
  )
    throw new SmokeStop('Rollout: expected a prepared change based on the scripted decision.')
  writeFileSync(flag, '100\n')
  await turn(
    'Read back the rollout and measure the checkpoint',
    `I applied the prepared fixture flag change. Run wl rollout ${INITIATIVE} --applied, then wl learn ${INITIATIVE} to read its due checkpoint. Stop for my decision.`,
    'a verified step and a measured checkpoint',
    INITIATIVE,
  )
  const checkpoint = events().find((event) => event.type === 'learn.checkpoint')
  if (
    checkpoint?.type !== 'learn.checkpoint' ||
    checkpoint.checkpoint.day !== 0 ||
    !checkpoint.checkpoint.impact.some(
      ({ metric, evidence }) => metric === 'title-errors' && evidence === 'observed',
    ) ||
    fixture.status(INITIATIVE)?.rollout?.steps.at(-1)?.exposure.evidence !== 'observed'
  )
    throw new SmokeStop('Checkpoint: expected a read-back and the observed metric in D+0.')
  await turn(
    'Record the initiative checkpoint decision',
    `The bounce rate for this checkpoint is 89%. I decide keep for ${INITIATIVE} because the guardrails are within their limits. Record the reading and then the decision with wl learn in this turn.`,
    'a recorded keep decision for the initiative',
    INITIATIVE,
  )
  if (
    !events().some(
      (event) =>
        event.type === 'learn.recorded' && event.heard === 'yes' && event.decision === 'keep',
    )
  )
    throw new SmokeStop('Checkpoint: the recorded keep decision lacks the scripted reply.')
}
