// How wl plan start answers: the same facts for a client, as one object, and for a person, as lines.
import { describeBaseline } from '../build/baseline.js'
import { NO_CHECKS } from '../check/report.js'
import { briefLines } from '../discover/from-brief.js'
import { framedLines } from '../frame/plan-from.js'
import { hostFor } from '../hosts/index.js'
import { impactTable } from '../learn/impact.js'
import { startLines } from '../learn/lessons.js'
import { repairLines } from '../product-errors/repair.js'
import { rulesLines, rulesPayload } from '../rules/inventory.js'
import type { Io } from '../shared/io.js'
import type { AfterRun } from '../state/events.js'
import { shownPath } from '../workspace/paths.js'
import { writingLine } from './budget.js'
import { difficultyText } from './difficulty.js'
import { sliceLine } from './initiative.js'
import { keptLines } from './kept.js'
import type { openPlan, surroundings } from './open.js'
import type { Origins, Source } from './origins.js'
import { slicePrdLines } from './prd.js'
import { budgetLine, fromPayload } from './start-shared.js'

/** Everything that a started plan says: where it comes from, its files and what is around it. */
interface StartedPlan {
  io: Io
  root: string
  slug: string
  from: Origins
  source: Source
  plan: ReturnType<typeof openPlan>
  around: ReturnType<typeof surroundings>
}

/** What `wl plan start` found and prepared, for a script. */
export function startPayload({ io, root, slug, from, plan, around }: StartedPlan) {
  const { aim, slice, prd, workType, issue, file, repairs, earlier } = from
  const { framed, brief, lessons, kept, replaced, adopted } = from
  const { run, budget, writing, guide, templateFile, read, issueFile } = plan
  const { checks, approvals, site, app, branch, guidance, rules, baseline } = around
  return {
    host: hostFor(root, io.env).id,
    run,
    slug,
    kind: 'change' as const,
    type: workType,
    slice: slice?.position ?? null,
    issue,
    branch,
    spec: file,
    ...(guide ? { guide: guide.payload } : {}),
    ...(templateFile ? { template: templateFile } : {}),
    checks,
    guidance,
    ...rulesPayload(rules),
    ...(site ? { site } : {}),
    ...(app ? { app: { start: app.start, ready: app.ready } } : {}),
    baseline,
    approvals,
    issueFile,
    issueProblem: read && 'problem' in read ? read.problem : null,
    after: earlier
      ? {
          ...earlier.after,
          note: earlier.note,
          ...(earlier.impact ? { impact: earlier.impact } : {}),
        }
      : null,
    ...(repairs ? { repairs } : {}),
    ...(aim ? { goal: { slug: aim.slug, brief: aim.lines, attempts: aim.attempts } } : {}),
    lesson: adopted,
    ...(prd ? { prd } : fromPayload(framed, brief)),
    proposeSuccess: workType === 'feat' || framed !== null,
    lessons,
    keptChecks: kept,
    budget,
    writingMedian: writing,
    ...(replaced.length ? { replacedChecks: replaced } : {}),
  }
}

/**
 * What `wl plan start` found and prepared, for whoever writes the spec now, in the order in which
 * they need it.
 */
export function startText(started: StartedPlan): string {
  const { io, slug, from, source, plan, around } = started
  const { slice, issue, file, lessons, kept, replaced, workType, framed, aim } = from
  const { budget, writing, guide, templateFile, read, issueFile } = plan
  const { checks, approvals, site, app, branch, rules, baseline } = around
  return [
    `Spec: ${shownPath(io.cwd, file)}`,
    ...(guide ? [guide.line] : []),
    ...(templateFile ? [`Template: ${shownPath(io.cwd, templateFile)}`] : []),
    ...(slice ? [sliceLine(slice.position)] : []),
    ...(slice?.slice.difficulty
      ? [
          `Difficulty: ${difficultyText(slice.slice.difficulty)}. The spec takes this level from the initiative unless it says another.`,
        ]
      : []),
    `Branch: ${branch}`,
    checks.length
      ? `Checks: ${checks.map((check) => `${check.name} (${check.command})`).join(', ')}`
      : NO_CHECKS,
    ...(baseline ? [describeBaseline(baseline, true)] : []),
    ...(site ? [`Site: ${site}`] : []),
    ...(app
      ? [
          `App: ${app.start}, ready at ${app.ready.join(' and ')}. A criterion can check the running change — checked by app command "<command>", with WHOLELOOP_APP_URL.`,
        ]
      : []),
    ...rulesLines(rules),
    ...(read && 'text' in read && issueFile
      ? [
          (source.maintenance || source.signal) && issue === null
            ? `${source.signal ? 'Signal' : 'Proposal'}: ${shownPath(io.cwd, issueFile)} (${read.title})`
            : `Issue: ${shownPath(io.cwd, issueFile)} (#${issue}, ${read.title})`,
        ]
      : []),
    ...originLines(started),
    ...(read && 'problem' in read
      ? [
          `Issue: #${issue} could not be read: ${read.problem}. Ask the person for its criteria, or plan from the idea.`,
        ]
      : []),
    // A feature is what users notice, and the section was easy to forget there (#100). Other
    // types may still have one; the guide says when.
    ...(workType === 'feat' && !framed && !aim
      ? [
          'Success: a feature is a change users notice, so propose a ## Success section saying how to tell after release whether it worked.',
        ]
      : []),
    `Approvals: ${approvals}`,
    budgetLine(budget, slug),
    ...(writing ? [writingLine(writing)] : []),
    ...startLines(lessons),
    ...keptLines(kept, replaced),
    approvals === 'none'
      ? `Next: write the spec at that path, then run wl plan approve ${slug} yourself`
      : `Next: write the spec at that path, ask the person to approve it, then run wl plan approve ${slug}`,
  ].join('\n')
}

/** What the plan starts from, before what is still missing and what comes next. */
function originLines({ slug, from }: StartedPlan): string[] {
  const { aim, slice, prd, repairs, earlier, origin, framed, brief, adopted } = from
  return [
    ...(earlier
      ? [
          describeAfter(earlier.after, earlier.note),
          ...(earlier.impact
            ? ['', 'Impact recorded in the earlier run', impactTable(earlier.impact), '']
            : []),
        ]
      : []),
    ...(repairs ? repairLines(repairs) : []),
    ...(aim ? ['', ...aim.lines, ''] : []),
    ...(adopted ? [`Adopts lesson: ${adopted.finding} (${adopted.runs.join(', ')})`] : []),
    ...(adopted?.file ? [`Spec context: adopt the lesson in ${adopted.file}.`] : []),
    ...(prd ? slicePrdLines(prd) : []),
    ...(framed && !prd
      ? framedLines(
          framed,
          'change',
          origin ? undefined : slice?.initiative.slug,
          slice && !origin
            ? {
                slug,
                measures: slice.initiative.slices?.find((other) => other.measures)?.slug ?? null,
              }
            : undefined,
        )
      : []),
    ...(brief && !prd
      ? briefLines(brief, 'change', origin ? undefined : slice?.initiative.slug)
      : []),
  ]
}

function describeAfter(after: AfterRun, note: string | null): string {
  const verb = after.decision === 'iterate' ? 'Iterates on' : 'Removes'
  return `${verb}: ${after.slug}, sent back with ${after.decision}${note ? `: ${note}` : ''}`
}
