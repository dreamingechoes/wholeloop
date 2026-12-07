// The checks a spec's Success section names, run after release (#90). Commands run as wl runs
// criteria; the person's checks are listed for them; a test cannot tell what happened after
// release, so it is reported as such rather than passed.
import { quoted } from '../build/criteria.js'
import { criterionLines, parseCriterion } from '../plan/criteria.js'
import { parseSpec, SUCCESS } from '../plan/spec.js'
import { evidenceLine } from '../shared/evidence.js'
import { runCommand } from '../shared/process.js'
import type { CriterionResult } from '../state/events.js'

export async function checkSuccess(
  specText: string,
  options: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number },
): Promise<CriterionResult[]> {
  const results: CriterionResult[] = []
  for (const line of criterionLines(parseSpec(specText).sections.get(SUCCESS) ?? '')) {
    const success = parseCriterion(line)
    if (!success) {
      results.push({
        text: line,
        status: 'unverified',
        evidence: 'its "checked by" form is not one wl can read',
      })
      continue
    }
    const parts: { status: CriterionResult['status']; evidence: string }[] = []
    for (const check of success.checks) {
      if (check.kind === 'person')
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
        const result = await runCommand(check.command, {
          cwd: options.cwd,
          env: { ...options.env, CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' },
          timeoutMs: options.timeoutMs,
        })
        const last = evidenceLine(result.output)
        parts.push(
          result.exitCode === 0
            ? { status: 'passed', evidence: `command ${quoted(check.command)} exited 0` }
            : {
                status: 'failed',
                evidence: result.timedOut
                  ? `command ${quoted(check.command)} timed out`
                  : `command ${quoted(check.command)} exited ${result.exitCode}${last ? `: ${last.slice(0, 160)}` : ''}`,
              },
        )
      }
    }
    const order: CriterionResult['status'][] = ['failed', 'unverified', 'person', 'passed']
    results.push({
      text: success.text,
      status: order.find((status) => parts.some((part) => part.status === status)) ?? 'passed',
      evidence: parts.map((part) => part.evidence).join('; '),
    })
  }
  return results
}
