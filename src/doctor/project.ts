// What wl doctor looks at in a repository: how its commands and its turns run, its app, and the files that
// the person wrote for the steps.
import { agentEnvironment, requireProjectEnvironment, secretProblem } from '../agent/environment.js'
import { appSettings } from '../check/chosen.js'
import { CONFIG_PATH, readConfig, unsharedConfig } from '../check/config.js'
import { formatCommand } from '../check/detect.js'
import { previewHeader } from '../check/settings/work.js'
import { oldFolders } from '../clean/old-folders.js'
import { guideProblems } from '../guides/problems.js'
import { usesOwnFolder } from '../install/access.js'
import { resolveBindings } from '../integrations/bindings.js'
import { projectRunner } from '../integrations/project-runner.js'
import { lastTrial, leaks } from '../policy/isolation.js'
import { angleFiles } from '../review/angle-files.js'
import { canRefuse } from '../rollout/exposure.js'
import { anglePlan, specAngles } from '../run/clients.js'
import { CliError } from '../shared/errors.js'
import { andList } from '../shared/text.js'
import { chosenTemplates, templateAdvice } from '../templates/choice.js'
import type { Checked, Finding } from './lines.js'

/** Where the commands of the project run. */
function runnerFindings(checkout: string, env: NodeJS.ProcessEnv): Checked[] {
  const findings: Checked[] = []
  try {
    const runner = projectRunner(checkout, env)
    findings.push({
      name: 'run.project',
      ok: true,
      detail: `${runner.location} (${runner.scope})${runner.source && runner.source !== runner.location ? ` · ${runner.source}` : ''}`,
    })
  } catch (error) {
    findings.push({
      name: 'run.project',
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
      next: 'choose how commands run with wl config bind run.project',
    })
  }
  return findings
}

/** Whether the change of a flag notices that somebody moved it. */
function flagFindings(checkout: string, store: string): Checked[] {
  const findings: Checked[] = []
  try {
    for (const { point, change } of resolveBindings(checkout, store))
      if (point.startsWith('flag.') && change?.includes('{percent}'))
        findings.push({
          name: point,
          ok: true,
          detail: canRefuse(change)
            ? 'its change can refuse when somebody moved it'
            : 'its change goes on when somebody moved it. With {from} in the command, it could refuse',
          ...(canRefuse(change) ? {} : { absent: true as const }),
        })
  } catch {
    // Settings that cannot be read have a finding of their own.
  }
  return findings
}

/** Where the turns without a person run, and what its last trial let through. */
function agentFindings(checkout: string, store: string, env: NodeJS.ProcessEnv): Checked[] {
  const findings: Checked[] = []
  try {
    const environment = agentEnvironment(checkout, env)
    if (environment) {
      requireProjectEnvironment(environment, checkout, env)
      const secret = secretProblem(environment, checkout)
      if (secret) throw secret
    }
    findings.push({
      name: 'run.agent',
      ok: true,
      detail: environment
        ? `${environment.location}: the turns without a person run there`
        : 'local (default): the turns without a person run on this machine, with their permissions',
      ...(environment ? {} : { absent: true }),
    })
    const trial = environment ? lastTrial(store, checkout) : null
    if (trial)
      findings.push({
        name: 'run.agent limits',
        ok: trial.passed,
        detail: trial.passed
          ? `nothing got through on ${trial.at.slice(0, 10)}, with ${andList(trial.clients)}`
          : `something got through on ${trial.at.slice(0, 10)}: ${leaks(trial).join('; ')}`,
        next: 'correct the environment, then grant the policy again with --isolated',
      })
  } catch (error) {
    findings.push({
      name: 'run.agent',
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
      next:
        error instanceof CliError
          ? error.next.replace(/^ask the person to (.*)\.$/, '$1')
          : 'choose where the turns run with wl config bind run.agent',
    })
  }
  return findings
}

/** How the app starts, for the criteria that look at it. */
function appFindings(checkout: string): Checked[] {
  const findings: Checked[] = []
  try {
    const app = appSettings(readConfig(checkout))
    findings.push({
      name: 'app',
      ok: true,
      detail: app
        ? `${app.start}, ready at ${app.ready.join(' and ')} within ${app.timeoutMs / 1000}s (repository)`
        : 'none (default): app criteria need wl config set app-start "<command>"',
      ...(app ? {} : { absent: true }),
    })
  } catch {
    // A broken config is reported by wl check; doctor still shows the rest.
  }
  return findings
}

/** The angles and the guides that a step could not use. */
function guidanceFindings(checkout: string, store: string, env: NodeJS.ProcessEnv): Checked[] {
  const findings: Checked[] = []
  for (const { file, problem, kind } of (['review', 'plan'] as const).flatMap((kind) =>
    angleFiles(checkout, env, undefined, kind).broken.map((one) => ({ ...one, kind })),
  ))
    findings.push({
      name: `${kind} angle ${file}`,
      ok: false,
      detail: `cannot be used: ${problem}`,
    })
  try {
    // A broken file has its own line, chosen or not.
    for (const problem of anglePlan(checkout, store, env).problems)
      if (!problem.startsWith('The angle in '))
        findings.push({ name: 'review-angles', ok: false, detail: problem })
    for (const problem of specAngles(checkout, store, env).problems)
      if (!problem.startsWith('The angle in '))
        findings.push({ name: 'plan-angles', ok: false, detail: problem })
  } catch {
    // Settings that cannot be read have their own error.
  }
  try {
    for (const { file, problem } of guideProblems(checkout, store, env))
      findings.push({ name: `guide ${file}`, ok: false, detail: `cannot be used: ${problem}` })
  } catch {
    // Settings that cannot be read have their own error.
  }
  return findings
}

/** The template of each document. */
function templateFindings(checkout: string, env: NodeJS.ProcessEnv): Checked[] {
  const findings: Checked[] = []
  for (const { document, choice } of chosenTemplates(checkout, env))
    findings.push({
      name: `${document} template`,
      ok: !choice.problem,
      detail: templateAdvice(document, choice) || `${choice.file ?? 'built-in'}`,
    })
  return findings
}

/** What wl doctor finds about the project, in the order in which it is shown. */
export const projectFindings = (
  checkout: string,
  store: string,
  env: NodeJS.ProcessEnv,
): Checked[] => [
  ...runnerFindings(checkout, env),
  ...flagFindings(checkout, store),
  ...agentFindings(checkout, store, env),
  ...appFindings(checkout),
  ...guidanceFindings(checkout, store, env),
  ...templateFindings(checkout, env),
]

/** The format command wl check --for runs before the checks (#259), so the person can see it. */
export function formatFinding(root: string): Checked {
  let format: ReturnType<typeof formatCommand> = null
  try {
    format = formatCommand(root)
  } catch {
    // An unreadable package.json is wl check's to report.
  }
  return {
    name: 'format',
    ok: true,
    detail: format
      ? `${format.command}, run before the checks of each attempt (${format.source === 'declared' ? 'the format setting' : 'the package format script'})`
      : 'none; set one with wl config set format "<command>" if a commit hook reformats files',
    ...(format ? {} : { absent: true }),
  }
}

/** What the person's own folder leaves behind in a repository that did not use it before (#463). */
export function folderFindings(root: string, store: string): Checked[] {
  if (!usesOwnFolder(root)) return []
  const offers: Checked[] = []
  if (unsharedConfig(root))
    offers.push({
      name: 'settings',
      ok: true,
      detail: `${CONFIG_PATH} is not committed; run wl config personal to keep it as your own settings, or commit it to share it`,
      offer: true,
    })
  let old: ReturnType<typeof oldFolders> = null
  try {
    old = oldFolders(store, root)
  } catch {
    // The store finding says why its runs cannot be read.
  }
  if (old && !old.open.length)
    offers.push({
      name: 'old folders',
      ok: true,
      detail: `no open work needs ${old.folders.join(' and ')}; run wl clean to see what is in them`,
      offer: true,
    })
  return offers
}

/**
 * The header rehearsals send to a protected preview (#245): which one and whether its variable is
 * set in this environment, never its value. A broken config is wl check's to report.
 */
export function previewFinding(root: string | null, env: NodeJS.ProcessEnv): Finding | null {
  let header: ReturnType<typeof previewHeader> = null
  try {
    header = root ? previewHeader(readConfig(root)?.['preview-header']) : null
  } catch {
    return null
  }
  if (!header) return null
  const set = Boolean(env[header.variable])
  return {
    name: 'preview header',
    ok: set,
    detail: set
      ? `${header.name}, its value read from ${header.variable}`
      : `${header.name}: ${header.variable} is not set; set it where wl runs before rehearsing`,
  }
}
