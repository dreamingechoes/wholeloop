// The checks a spec's Success section names, run after release (#90). Commands run as wl runs
// criteria; the person's checks are listed for them; a test cannot tell what happened after
// release, so it is reported as such rather than passed.
import { quoted } from '../build/criteria.js'
import { metricName } from '../metrics/plan.js'
import { meetsTarget } from '../metrics/value.js'
import { criterionLines, parseSuccessCriterion } from '../plan/criteria.js'
import { locateScripts } from '../plan/scripts.js'
import { parseSpec, SUCCESS } from '../plan/spec.js'
import { withFailureOutput } from '../shared/evidence.js'
import { runCommand } from '../shared/process.js'
import type {
  CriterionResult,
  MetricReport,
  PersonCheck,
  RehearsalResult,
} from '../state/events.js'

function originPattern(site: string): RegExp {
  const escaped = site.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // Match a URL origin, keeping its path and avoiding a lookalike host, port or userinfo. A shell
  // variable may follow it, as in https://example.com$path, when the variable holds the path (#258).
  return new RegExp(`(^|[\\s"\\x27=(])${escaped}(?=$|[/?#\\s"\\x27);|&$])`, 'g')
}

/**
 * The command with the address of the preview in place of the site, or null when it never names the
 * site: it would then prove nothing about the preview.
 */
export function previewCommand(command: string, site: string, preview: string): string | null {
  const replaced = command.replace(originPattern(site), (_, before: string) => before + preview)
  return replaced === command ? null : replaced
}

/** Whether some check of the outcome calls the site, so that there is something to rehearse. */
export function hasSuccessCommandAtSite(specText: string, site: string): boolean {
  return successLines(specText).some((line) =>
    parseSuccessCriterion(line)?.checks.some(
      (check) => check.kind === 'command' && originPattern(site).test(check.command),
    ),
  )
}

const successLines = (specText: string) =>
  criterionLines(parseSpec(specText).sections.get(SUCCESS) ?? '')

/** A Success line that a rehearsal will not run on the preview, with why, check by check (#258). */
interface RehearsalGapLine {
  text: string
  reasons: string[]
}

/**
 * The Success lines a rehearsal would not fully run, decided from the spec alone, so the person
 * sees them before approving rather than after the merge. A line counts only when every check on
 * it runs on the preview: the same rule checkSuccess applies.
 */
export function rehearsalGaps(specText: string, site: string): RehearsalGapLine[] {
  const gaps: RehearsalGapLine[] = []
  for (const line of successLines(specText)) {
    const success = parseSuccessCriterion(line)
    if (!success) {
      gaps.push({ text: line, reasons: ['its "checked by" form is not one wl can read'] })
      continue
    }
    const reasons = success.checks.flatMap((check) =>
      check.kind === 'person'
        ? ['checked by the person']
        : check.kind === 'metric'
          ? []
          : check.kind === 'test'
            ? ['checked by a test']
            : previewCommand(check.command, site, 'https://preview.invalid') === null
              ? [otherOrigin(check.command, site)]
              : [],
    )
    if (reasons.length) gaps.push({ text: success.text, reasons })
  }
  return gaps
}

/**
 * Why a command is not rehearsed when it does not use the site. A URL on another origin is named
 * with the site, which is how a misspelt domain shows before anything runs (#268).
 */
function otherOrigin(command: string, site: string): string {
  for (const [url] of command.matchAll(/https?:\/\/[^\s"'`)<>|;]+/g)) {
    try {
      const origin = new URL(url).origin
      if (origin !== site) return `command ${quoted(command)} uses ${origin}, not the site ${site}`
    } catch {
      // Not a URL after all: look at the next one.
    }
  }
  return `command ${quoted(command)} does not use the site origin`
}

// A comparison before the person's inputs reuses the actual command evidence, in order.
export type SuccessCommandResults = Map<number, Pick<CriterionResult, 'status' | 'evidence'>>

/**
 * Run each check of the outcome. A line with several ones is as good as its worst, and what only a
 * person can see is never taken as passed.
 */
export async function checkSuccess(
  specText: string,
  options: {
    cwd: string
    env: NodeJS.ProcessEnv
    timeoutMs: number
    metrics?: readonly MetricReport[]
    confirmations?: readonly PersonCheck[]
    commandResults?: SuccessCommandResults
  },
  target?: { site: string; preview?: string },
): Promise<RehearsalResult[]> {
  const rehearsal =
    target?.preview !== undefined ? { site: target.site, preview: target.preview } : null
  const beforeChange = target && !rehearsal
  const results: RehearsalResult[] = []
  let commandIndex = 0
  for (const line of successLines(specText)) {
    const success = parseSuccessCriterion(line)
    if (!success) {
      if (beforeChange) continue
      results.push({
        text: line,
        status: 'unverified',
        evidence: 'its "checked by" form is not one wl can read',
        ...(rehearsal ? { line } : {}),
      })
      continue
    }
    const parts: { status: CriterionResult['status']; evidence: string }[] = []
    const checks = beforeChange
      ? success.checks.filter(
          (check) => check.kind === 'command' && originPattern(target.site).test(check.command),
        )
      : success.checks
    if (!checks.length) continue
    for (const check of checks) {
      if (check.kind === 'metric') {
        const metric = options.metrics?.find(({ metric }) => metric === metricName(check.name))
        const met = metric ? meetsTarget(metric, metric.baseline, check.target) : null
        parts.push({
          status: met === null ? 'unverified' : met ? 'passed' : 'failed',
          evidence:
            met === null
              ? `metric ${check.name}: ${metric?.state === 'value' ? 'comparison unavailable' : (metric?.state ?? 'not read')}`
              : `metric ${check.name} ${met ? 'met' : 'missed'} its target ${check.target}`,
        })
      } else if (
        check.kind === 'person' &&
        options.confirmations?.some((item) => item.criterion === line)
      ) {
        const confirmed = options.confirmations.find((item) => item.criterion === line)
        parts.push({
          status: confirmed?.met ? 'passed' : 'failed',
          evidence: `checked by the person: ${confirmed?.note}`,
        })
      } else if (check.kind !== 'command' && rehearsal)
        parts.push({
          status: 'not run',
          evidence: `not rehearsable: checked by ${check.kind === 'person' ? 'the person' : 'a test'}`,
        })
      else if (check.kind === 'person')
        parts.push({
          status: 'person',
          evidence: `for the person${check.detail ? `, ${check.detail}` : ''}`,
        })
      else if (check.kind === 'test')
        parts.push({
          status: 'unverified',
          evidence: `a test cannot tell what happened after release; check it with a command or the person`,
        })
      else {
        const command = rehearsal
          ? previewCommand(check.command, rehearsal.site, rehearsal.preview)
          : check.command
        if (command === null) {
          parts.push({
            status: 'not run',
            evidence: `not rehearsable: command ${quoted(check.command)} does not use the site origin`,
          })
          continue
        }
        const index = commandIndex++
        const recorded = options.commandResults?.get(index)
        if (recorded) {
          parts.push(recorded)
          continue
        }
        const result = await runCommand(locateScripts(command, options.cwd), {
          cwd: options.cwd,
          env: { ...options.env, CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' },
          timeoutMs: options.timeoutMs,
        })
        const part: Pick<CriterionResult, 'status' | 'evidence'> =
          result.exitCode === 0
            ? { status: 'passed', evidence: `command ${quoted(command)} exited 0` }
            : {
                status: 'failed',
                evidence: withFailureOutput(
                  result.timedOut
                    ? `command ${quoted(command)} timed out`
                    : `command ${quoted(command)} exited ${result.exitCode}`,
                  result.output,
                ),
              }
        parts.push(part)
        options.commandResults?.set(index, part)
      }
    }
    const order: CriterionResult['status'][] = [
      'failed',
      'unverified',
      'not run',
      'person',
      'passed',
    ]
    results.push({
      text: success.text,
      status: order.find((status) => parts.some((part) => part.status === status)) ?? 'passed',
      evidence: parts.map((part) => part.evidence).join('; '),
      ...(target ? { line } : {}),
    })
  }
  return results
}
