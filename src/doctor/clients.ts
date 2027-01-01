// The clients that wl doctor finds: their modules, wl itself, and the skills, rule and folder of each one.
import { ADAPTERS } from '../../adapters/index.js'
import { clientModules } from '../../adapters/registry.js'
import { allowedIn, usesOwnFolder } from '../install/access.js'
import type { AdapterContext, ClientAdapter, Scope } from '../install/adapter.js'
import { ruleFile, skillsState } from '../install/client.js'
import { resolveBindings } from '../integrations/bindings.js'
import { withoutSessions } from '../run/guard.js'
import { reachTool } from '../run/turn-tool.js'
import { cloneOf } from '../shared/installed.js'
import type { Io } from '../shared/io.js'
import { findOnPath } from '../shared/path-command.js'
import { projectsRoot, storeRoot } from '../state/location.js'
import { VERSION } from '../version.js'
import type { Checked, Finding, Ready } from './lines.js'

/** What the module of each client said when it loaded, all of them or the one that was named. */
export function moduleFindings(only: string | undefined) {
  const modules = clientModules().filter((module) => !only || module.id === only)
  const findings: Checked[] = modules.flatMap((module) => [
    {
      name: `client ${module.id}`,
      ok: module.loaded,
      detail: `${module.loaded ? 'loaded from' : 'not loaded from'} ${module.source}`,
      ...(module.loaded ? {} : { next: `run wl doctor ${module.id} and correct the module` }),
    },
    ...module.findings.map((finding) => ({
      ...finding,
      name: `${module.id} ${finding.name}`,
      detail: `${finding.detail} (${module.source})`,
      ...(finding.ok ? {} : { next: `correct the module, then run wl doctor ${module.id}` }),
    })),
  ])
  return { modules, findings }
}

/** Node.js, and the wl that the skills will call. */
export function programFindings(env: NodeJS.ProcessEnv): Checked[] {
  const findings: Checked[] = []
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 13))
    findings.push({
      name: 'Node.js',
      ok: false,
      detail: `${process.versions.node}. Install Node.js 22.13 or newer and run wl doctor again.`,
    })
  const wl = findOnPath('wl', env)
  const clone = wl && cloneOf(wl)
  findings.push({
    name: 'wl',
    ok: Boolean(wl),
    detail: wl
      ? `${wl} (${VERSION})${clone ? `. It is linked to the clone in ${clone}, and each build there changes it` : ''}`
      : 'not on PATH; run npm install -g wholeloop (or npm link in a clone)',
    ...(clone ? { offer: true } : {}),
  })
  return findings
}

/** The skills of one client in one scope, with its rule. Null when it has none there. */
function skillsFindings(
  adapter: ClientAdapter,
  scope: Scope,
  ctx: AdapterContext,
): Checked[] | null {
  const state = skillsState(adapter, scope, ctx)
  if (!state) return null
  const { dir, record, edited, missing, older, changed } = state
  const reinstall = `run wl install ${adapter.id}${scope === 'project' ? ' --scope project' : ''}`
  const settings = adapter.settingsFile(scope, ctx)
  const matchedRule = ruleFile(adapter, scope, ctx, settings)
  return [
    {
      name: `${adapter.id} ${scope}`,
      ok: !missing.length && !older && !changed,
      detail: [
        `skills ${record.version} in ${dir}`,
        ...(older
          ? [`older than wl ${VERSION}; ${reinstall}`]
          : changed
            ? [`different from the skills in wl ${VERSION}; ${reinstall}`]
            : []),
        ...(missing.length ? [`missing ${missing.join(', ')}`] : []),
        ...(edited.length ? [`edited ${edited.join(', ')}`] : []),
      ].join('; '),
      ...(missing.length && !older && !changed ? { next: reinstall } : {}),
      ...(edited.length ? { offer: true } : {}),
    },
    {
      name: `${adapter.id} ${scope} rule`,
      ok: Boolean(matchedRule),
      detail: matchedRule
        ? `${adapter.rule} in ${matchedRule}`
        : `add ${adapter.ruleSnippet} to ${settings}`,
    },
  ]
}

/** The skills of the selected client, or of all of them, and the clients that have some. */
export function installedFindings(
  selected: ClientAdapter | null,
  ctx: AdapterContext,
  env: NodeJS.ProcessEnv,
) {
  const findings: Checked[] = []
  const installed: Ready['clients'] = []
  for (const adapter of selected ? [selected] : Object.values(ADAPTERS)) {
    let needsFolder = false
    for (const scope of ['user', 'project'] as const) {
      if (scope === 'project' && !ctx.root) continue
      const found = skillsFindings(adapter, scope, ctx)
      findings.push(
        ...(found ?? [
          {
            name: `${adapter.id} ${scope}`,
            ok: true,
            detail: 'skills not installed',
            absent: true as const,
          },
        ]),
      )
      if (found) needsFolder = true
    }
    if (needsFolder)
      installed.push({
        id: adapter.id,
        parts: ['rule', ...(adapter.folderAccess && usesOwnFolder(ctx.root) ? ['folder'] : [])],
      })
    if (needsFolder && adapter.folderAccess && usesOwnFolder(ctx.root)) {
      const allowed = allowedIn(adapter, ctx)
      const folder = projectsRoot(env)
      findings.push({
        name: `${adapter.id} folder`,
        ok: Boolean(allowed),
        detail: allowed
          ? `can edit ${folder}, as ${allowed} says`
          : `cannot edit ${folder} without asking; run wl install ${adapter.id}`,
      })
    }
  }
  if (!installed.length)
    findings.push({
      name: 'skills',
      ok: false,
      detail: `not installed anywhere; run wl install ${selected?.id ?? `<${Object.keys(ADAPTERS).join('|')}>`}`,
    })
  return { findings, installed }
}

/** Each bound tool, as a turn of wl would find it. Only when asked for one client: it starts servers. */
export async function toolFindings(
  adapter: ClientAdapter,
  context: AdapterContext,
  io: Io,
): Promise<Finding[]> {
  let sources: string[]
  try {
    sources = resolveBindings(context.root ?? '', storeRoot(io.env)).flatMap(
      ({ point, channel, source }) =>
        point.startsWith('research.') && channel === 'client-tool' && source ? [source] : [],
    )
  } catch {
    // Settings that cannot be read have their own error.
    return []
  }
  return Promise.all(
    [...new Set(sources)].map(async (source) => {
      const reached = await reachTool(adapter, source, { ...context, env: withoutSessions(io.env) })
      return 'use' in reached
        ? {
            name: `tool ${source}`,
            ok: true,
            detail: reached.unlisted
              ? `a turn of wl can use its server, and no other tool. ${adapter.label} does not list its tools, so check the name`
              : 'a turn of wl can use it, and no other tool',
          }
        : { name: `tool ${source}`, ok: false, detail: `${reached.problem}.` }
    }),
  )
}
