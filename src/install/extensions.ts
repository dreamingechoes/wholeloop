// Only the per-user configuration may nominate executable adapter modules (#353).
import { statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BUNDLED_ADAPTERS } from '../../adapters/index.js'
import type { ClientModuleReport, ClientModules } from '../../adapters/registry.js'
import type { Config } from '../check/config.js'
import { storeRoot } from '../state/location.js'
import { readUserConfig } from '../state/store.js'
import type { AdapterContext, ClientAdapter } from './adapter.js'

const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

/** The id in the key of a client module, or null for any other setting. */
export const clientKey = (key: string) => (key.startsWith('client.') ? key.slice(7) : null)

/** The client modules that a configuration names. It loads none. */
export function clientDeclarations(config: Config | null) {
  return Object.entries(config ?? {}).flatMap(([key, value]) => {
    const id = clientKey(key)
    return id !== null ? [{ id, value }] : []
  })
}

/**
 * The file of a client module. It throws for one that is not there and for the name of a client
 * that comes with `wl`.
 */
export function clientModulePath(id: string, value: string, cwd: string) {
  if (!ID.test(id)) throw new Error('Use a lowercase client id with letters, digits and dashes.')
  if (Object.hasOwn(BUNDLED_ADAPTERS, id))
    throw new Error(`The bundled client ${id} is already registered.`)
  if (!value.trim()) throw new Error('Give the path to the client module.')
  const file = resolve(cwd, value)
  if (!statSync(file, { throwIfNoEntry: false })?.isFile())
    throw new Error('The client module file was not found.')
  return file
}

type Finding = ClientModuleReport['findings'][number]
const nonempty = (value: unknown) => typeof value === 'string' && value.trim().length > 0
const strings = (value: unknown) => Array.isArray(value) && value.every(nonempty)
const callable = (value: unknown) => typeof value === 'function'

function fields(value: unknown, id: string): value is ClientAdapter {
  if (!value || typeof value !== 'object') return false
  const adapter = value as Partial<ClientAdapter>
  return (
    adapter.id === id &&
    nonempty(adapter.label) &&
    ['invoke', 'skillsDir', 'settingsFile', 'hasRule', 'session'].every((key) =>
      callable(adapter[key as keyof ClientAdapter]),
    ) &&
    callable(adapter.headless?.start) &&
    callable(adapter.headless?.trace) &&
    nonempty(adapter.rule) &&
    nonempty(adapter.ruleSnippet) &&
    strings(adapter.processNames) &&
    Boolean(adapter.processNames?.length) &&
    strings(adapter.guidanceFiles) &&
    strings(adapter.environment?.sessionVariables) &&
    Boolean(adapter.environment?.sessionVariables.length) &&
    strings(adapter.environment?.configVariables) &&
    (adapter.environment?.signInVariables === undefined ||
      strings(adapter.environment.signInVariables)) &&
    [
      'settingsFiles',
      'readSession',
      'canReadStore',
      'mcpServers',
      'readToolCalls',
      'toolsUsed',
      'doctorFindings',
      'findSessions',
    ].every(
      (key) =>
        adapter[key as keyof ClientAdapter] === undefined ||
        callable(adapter[key as keyof ClientAdapter]),
    ) &&
    (adapter.folderAccess === undefined ||
      (['files', 'lines', 'allows', 'insertion'] as const).every((key) =>
        callable(adapter.folderAccess?.[key]),
      )) &&
    ['installNotes', 'guidanceOverrides'].every(
      (key) =>
        adapter[key as keyof ClientAdapter] === undefined ||
        strings(adapter[key as keyof ClientAdapter]),
    ) &&
    [adapter.toolResultNote, adapter.sandboxNote].every(
      (note) => note === undefined || nonempty(note),
    )
  )
}

function inside(base: string, file: string) {
  if (typeof file !== 'string' || !isAbsolute(file)) return false
  const path = relative(base, file)
  return path !== '' && !isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`)
}

/**
 * Whether a client module keeps the interface of a client. It needs no installed client and touches
 * no home folder.
 */
export function moduleFindings(value: unknown, id: string): Finding[] {
  const finding = (name: string, verify: () => boolean, detail: string): Finding => {
    try {
      return { name, ok: verify(), detail }
    } catch {
      return { name, ok: false, detail }
    }
  }
  const required = fields(value, id)
  const checks: Finding[] = [
    {
      name: 'required fields',
      ok: required,
      detail: 'The module exports the declared id, adapter fields and functions.',
    },
  ]
  if (!required)
    return [
      ...checks,
      ...['install paths', 'rule recognition', 'session detection'].map((name) => ({
        name,
        ok: false,
        detail: 'Cannot check until the required fields pass.',
      })),
    ]
  const home = join(tmpdir(), 'wholeloop-module-home')
  const root = join(tmpdir(), 'wholeloop-module-project')
  const context: AdapterContext = { home, root, cwd: root, env: { HOME: home, USERPROFILE: home } }
  checks.push(
    finding(
      'install paths',
      () =>
        (['user', 'project'] as const).every((scope) => {
          const base = scope === 'user' ? home : root
          const skills = value.skillsDir(scope, context)
          const settings = value.settingsFile(scope, context)
          return (
            inside(base, skills) &&
            inside(base, settings) &&
            skills !== settings &&
            (value.settingsFiles?.(scope, context) ?? []).every((file) => inside(base, file))
          )
        }),
      'Skills and settings resolve inside their user or repository scope.',
    ),
  )
  checks.push(
    finding(
      'rule recognition',
      () =>
        value.hasRule(value.ruleSnippet) === true &&
        value.hasRule('') === false &&
        value.hasRule('{ broken syntax') === false &&
        value.invoke('wl-plan', 'Trim names').includes('wl-plan Trim names'),
      'The adapter recognises its rule and formats a skill invocation.',
    ),
  )
  checks.push(
    finding(
      'session detection',
      () =>
        value.session({}) === null &&
        value.session(
          Object.fromEntries(
            value.environment.sessionVariables.map((name) => [name, 'fixture-session']),
          ),
        ) === 'fixture-session',
      'The adapter recognises a session from its declared variables.',
    ),
  )
  return checks
}

/**
 * Load the modules that the person declared. This runs their code, so a repository can never name
 * one.
 */
export function loadClientModules(env: NodeJS.ProcessEnv): ClientModules | Promise<ClientModules> {
  const modules: ClientModules = { adapters: {}, reports: [] }
  let config: Config | null
  try {
    config = readUserConfig(storeRoot(env))
  } catch {
    // Config commands diagnose a broken store. It cannot nominate an executable module.
    return modules
  }
  const declarations = clientDeclarations(config)
  // Normal commands reach their first output synchronously. Only executable extensions
  // need an asynchronous import before dispatch.
  if (!declarations.length) return modules
  return loadDeclaredModules(declarations, modules)
}

async function loadDeclaredModules(
  declarations: ReturnType<typeof clientDeclarations>,
  modules: ClientModules,
) {
  for (const { id, value } of declarations) {
    const source = typeof value === 'string' ? value : '(invalid path)'
    const report: ClientModuleReport = { id, source, loaded: false, findings: [] }
    modules.reports.push(report)
    try {
      if (!ID.test(id) || Object.hasOwn(BUNDLED_ADAPTERS, id) || !isAbsolute(source))
        throw new Error('Invalid declaration.')
      const file = clientModulePath(id, source, '.')
      const imported: unknown = (await import(pathToFileURL(file).href)).default
      report.findings = moduleFindings(imported, id)
      if (report.findings.every(({ ok }) => ok) && fields(imported, id)) {
        modules.adapters[id] = imported
        report.loaded = true
      }
    } catch {
      // Module error messages may include configuration values. Report the failed check only.
      report.findings = [
        { name: 'module load', ok: false, detail: 'Cannot load the declared module file.' },
      ]
    }
  }
  return modules
}
