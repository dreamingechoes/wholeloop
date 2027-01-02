// What a repository and this machine already have for a first change (#483). Reading is all it does:
// wl setup, wl doctor and wl plan start ask here, so that they never disagree.
import { createHash } from 'node:crypto'
import { ADAPTERS, DEFAULT_ADAPTER } from '../../adapters/index.js'
import { agentEnvironment } from '../agent/environment.js'
import { detectSession } from '../agent/session.js'
import { setupCommand, testPaths, worktreeLinks, worktreesOn } from '../check/chosen.js'
import { type Config, readConfig, readSharedConfig } from '../check/config.js'
import { conventionsIn } from '../check/conventions.js'
import { checkOrigin, detectChecks, formatCommand } from '../check/detect.js'
import { APPROVALS, type Approvals } from '../check/settings/work.js'
import { projectFiles } from '../check/test-paths.js'
import type {
  SetupChoice,
  SetupProjectQuestion,
  SetupQuestion,
  SetupReport,
} from '../contracts/setup.js'
import { hostFor } from '../hosts/index.js'
import type { AdapterContext, ClientAdapter } from '../install/adapter.js'
import { clientReady, englishList } from '../install/client.js'
import { adapterContext } from '../install/context.js'
import { resolveBindings } from '../integrations/bindings.js'
import { detectRecipes } from '../integrations/recipes.js'
import { LEVELS } from '../plan/difficulty.js'
import { storedPolicy } from '../policy/policy.js'
import { repositoryPreferences } from '../rules/inventory.js'
import { APPROVAL_DEFAULT } from '../rules/order.js'
import { choiceName, type Resolved, resolveChoices } from '../run/choice.js'
import { CliError } from '../shared/errors.js'
import { configuredOrigin, defaultBranch, revision } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { findOnPath } from '../shared/path-command.js'
import { storeRoot } from '../state/location.js'
import { readSetupAnswers, readUserConfig, type SetupAnswers } from '../state/store.js'
import { templateFor } from '../templates/choice.js'
import { commandsIn } from './commands.js'
import { formatterCommand } from './formatter.js'
import { ignoredSettings } from './ignored.js'
import {
  decidesQuestion,
  openQuestions,
  PART_NAMES,
  projectQuestions,
  testsQuestion,
  trackerRecipes,
} from './questions.js'
import { testFiles } from './test-files.js'
import { unfollowed } from './unfollowed.js'

type Blocker = SetupReport['blocked'][number]
type Row = SetupReport['ready'][number]

export interface Look extends Omit<SetupReport, 'applied' | 'outside' | 'preview'> {
  root: string
  context: AdapterContext
  config: Config | null
  project: SetupProjectQuestion[]
  questions: SetupQuestion[]
}

const MEANING: Record<Approvals, string> = {
  'spec-and-result': 'you approve the spec, and the result before the commit',
  spec: 'you approve the spec, and the checked result is committed',
  none: 'nothing waits for you before the pull request',
}
const HOSTS = { github: 'GitHub', gitlab: 'GitLab' }

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

function checks(root: string): Row | Blocker {
  const name = 'Checks'
  try {
    const detection = detectChecks(root)
    const { checks: found, source } = detection
    if (found.length)
      return {
        name,
        detail: `${found.map((check) => check.name).join(', ')}, from ${source === 'config' ? 'your settings' : checkOrigin(detection)}`,
      }
  } catch (error) {
    return { name, detail: reasonOf(error), next: 'correct the file, then run wl setup again' }
  }
  return {
    name,
    detail: 'No command proves that a change works.',
    next: 'wl config add-check test "<command>"',
  }
}

/** A new change starts from a commit and ends in a request, so both ends have to exist. */
function history(root: string): Blocker[] {
  const base = defaultBranch(root)
  if (revision(root, `refs/heads/${base}`) || revision(root, 'HEAD')) return []
  return [
    {
      name: 'Commit',
      detail: 'The repository has no commit for a change to start from.',
      next: 'git add --all, then git commit',
    },
  ]
}

function codeHost(root: string, env: NodeJS.ProcessEnv, known?: boolean): Row | Blocker {
  const name = 'Code host'
  if (!configuredOrigin(root))
    return {
      name,
      detail: 'There is no origin to open a request in.',
      next: 'git remote add origin <address>',
    }
  try {
    const host = hostFor(root, env)
    if (known ?? host.signedIn()) return { name, detail: `${HOSTS[host.id]}, signed in` }
    // Says whether its command is missing or only not signed in.
    host.requireAuth()
    return { name, detail: `${HOSTS[host.id]}, signed in` }
  } catch (error) {
    return {
      name,
      detail: reasonOf(error),
      next: error instanceof CliError ? error.next.replace(/^ask the person to /, '') : 'wl doctor',
    }
  }
}

/** The client that a step without any other choice would use, whatever client asks. */
export function headlessClient(config: Config | null, env: NodeJS.ProcessEnv): Resolved {
  return resolveChoices({
    repository: config,
    user: readUserConfig(storeRoot(env)),
    fallback: { client: DEFAULT_ADAPTER.id, from: 'the default client' },
  }).run
}

function client(
  config: Config | null,
  context: AdapterContext,
  last?: string,
): { choice?: SetupChoice; adapter?: ClientAdapter; blocked?: Blocker; open?: string[] } {
  const { env } = context
  const present = Object.values(ADAPTERS).filter(({ id }) => findOnPath(id, env))
  const current = headlessClient(config, env)
  const chosen = /-client in /.test(current.clientFrom) ? current.client : undefined
  const names = Object.keys(ADAPTERS)
  if (!present.length)
    return {
      blocked: {
        name: 'Client',
        detail: `None of ${englishList(names)} is on your PATH.`,
        next: 'install one of them, then run wl setup again',
      },
    }
  const missing =
    chosen && !present.some(({ id }) => id === chosen)
      ? {
          name: 'Client',
          detail: `${chosen}, chosen as ${current.clientFrom}, is not on your PATH.`,
          next: 'install it, or apply another client from this page',
        }
      : undefined
  // A client that the team chose cannot be replaced from one person's settings.
  if (missing && context.root && readSharedConfig(context.root)?.['run-client'])
    return { blocked: { ...missing, next: 'install it' } }
  const session = detectSession(env)?.client
  const pick =
    present.find(({ id }) => id === chosen) ??
    present.find(({ id }) => id === last) ??
    present.find(({ id }) => id === session) ??
    present.find((adapter) => clientReady(adapter, context)) ??
    present[0]
  if (!pick) return {}
  const others =
    present.length > 1
      ? `of ${englishList(present.map(({ id }) => id))}, all on PATH`
      : 'the only one on PATH'
  const reason =
    pick.id === chosen
      ? 'already chosen'
      : pick.id === last
        ? `the one of your last repository, ${others}`
        : pick.id === session
          ? `the client you are in, ${others}`
          : others
  return {
    open: chosen ? [] : [pick.id, ...present.map(({ id }) => id).filter((id) => id !== pick.id)],
    adapter: pick,
    choice: {
      name: 'client',
      value: pick.id,
      reason,
      set: clientReady(pick, context) && current.client === pick.id,
    },
    ...(missing ? { blocked: missing } : {}),
  }
}

/** Whether somebody already said how much wl decides here, with a setting, a rule or a policy. */
function worksAlready(root: string, env: NodeJS.ProcessEnv, config: Config | null): boolean {
  const policy = storedPolicy(storeRoot(env), root)
  return (
    repositoryPreferences(root, env, config).approvals.file !== APPROVAL_DEFAULT ||
    Boolean(policy && !policy.revoked && Date.parse(policy.expiresAt) > Date.now())
  )
}

function approvals(root: string, env: NodeJS.ProcessEnv, config: Config | null): SetupChoice {
  const { value, file } = repositoryPreferences(root, env, config).approvals
  const level = APPROVALS.find((known) => known === value) ?? 'spec-and-result'
  return {
    name: 'approvals',
    value: level,
    reason: `${MEANING[level]}${file === APPROVAL_DEFAULT ? '' : `, from ${file}`}`,
    set: true,
  }
}

function models(
  config: Config | null,
  env: NodeJS.ProcessEnv,
  id: string,
  last: SetupAnswers = {},
): SetupChoice[] {
  const user = readUserConfig(storeRoot(env))
  const { plan, build } = resolveChoices({
    repository: config,
    user,
    fallback: { client: id, from: '' },
  })
  // A choice made for another client says nothing about this one.
  if ((plan.client === id && plan.model) || (build.client === id && build.model)) return []
  if (last.client === id && last.models && !PART_NAMES.some((name) => last[name]))
    return [
      {
        name: 'models',
        value: last.models,
        reason: 'the ones of your last repository',
        set: false,
      },
    ]
  return [
    {
      name: 'models',
      value: 'none',
      reason: `the default of ${id}; name one model, or <plan>,<build>`,
      set: true,
    },
  ]
}

function links(root: string, config: Config | null): SetupChoice[] {
  const chosen = worktreeLinks(config)
  if (chosen.length)
    return [{ name: 'links', value: chosen.join(','), reason: 'already chosen', set: true }]
  const found = ignoredSettings(root)
  return found.length
    ? [
        {
          name: 'links',
          value: found.join(','),
          reason: 'ignored by Git, and a new worktree does not have it',
          set: false,
        },
      ]
    : []
}

/** A program on PATH is on every machine of a kind, so only the repository's own files count. */
function recipes(
  root: string,
  context: AdapterContext,
  queues: ReadonlySet<string>,
): SetupChoice[] {
  let found: { recipe: string; evidence: string[] }[] = []
  try {
    found = detectRecipes(context, resolveBindings(root, storeRoot(context.env)), [])
      .proposals.filter(({ recipe }) => !queues.has(recipe))
      .map(({ recipe, evidence }) => ({
        recipe,
        evidence: evidence.filter((line) => !line.endsWith(' on PATH')),
      }))
      .filter(({ evidence }) => evidence.length)
  } catch {
    // A binding that cannot be read has its own error where it is used.
  }
  return found.length
    ? [
        {
          name: 'recipes',
          value: found.map(({ recipe }) => recipe).join(','),
          reason: found.flatMap(({ evidence }) => evidence).join(', '),
          set: false,
        },
      ]
    : []
}

function format(root: string): SetupChoice[] {
  if (formatCommand(root)) return []
  const found = formatterCommand(root)
  return found ? [{ name: 'format', value: found.command, reason: found.reason, set: false }] : []
}

/** A reading that fails leaves its own row out: what is broken is reported where it is used. */
function attempt<T>(read: () => T, otherwise: T): T {
  try {
    return read()
  } catch {
    return otherwise
  }
}

/** What stops a first change here. The sign-in is asked for unless the caller already knows it. */
export function blockers(root: string, io: Io, signedIn?: boolean): Blocker[] {
  const config = attempt(() => readConfig(root), null)
  const found = attempt(() => client(config, { ...adapterContext(io), root }), {})
  const rows = [checks(root), ...history(root), codeHost(root, io.env, signedIn)]
  return [
    ...rows.filter((row): row is Blocker => 'next' in row),
    ...(found.blocked ? [found.blocked] : []),
  ]
}

/** The clients that the settings give to each level, once they tell the levels apart. */
function builders(config: Config | null, env: NodeJS.ProcessEnv): Row[] {
  const { build, levels } = resolveChoices({
    repository: config,
    user: readUserConfig(storeRoot(env)),
    fallback: { client: DEFAULT_ADAPTER.id, from: 'the default client' },
  })
  if (!levels) return []
  const own = LEVELS.map((level) => ({ level, ...(level === 'normal' ? build : levels[level]) }))
  const missing = own.filter(({ client }) => !findOnPath(client, env))
  return [
    {
      name: 'Builds',
      detail: own.map((one) => `${one.level} tasks with ${choiceName(one)}`).join(', '),
    },
    ...missing.map(({ level, client, clientFrom }) => ({
      name: 'Client',
      detail: `${client}, which builds ${level} tasks through ${clientFrom}, is not on your PATH.`,
      next: `install it, or choose another with wl config set build${level === 'normal' ? '' : `-${level}`}-client <id>`,
    })),
  ]
}

/** Whether somebody said what a new copy needs, also when that is nothing. */
const declaresSetup = (config: Config | null) =>
  config?.setup !== undefined && config.setup !== 'detect'

/**
 * Everything that was found and what to ask. What cannot be read becomes something to correct and
 * does not stop the rest.
 */
export function lookAt(root: string, io: Io): Look {
  const context = { ...adapterContext(io), root }
  const config = attempt(() => readConfig(root), null)
  const rows = [
    checks(root),
    ...history(root),
    codeHost(root, io.env),
    ...attempt(() => builders(config, io.env), []),
  ]
  const setup = setupCommand(config, root)
  const template = attempt(() => templateFor(root, io.env, 'pull-request').file, undefined)
  const store = storeRoot(io.env)
  const last = readSetupAnswers(store)
  const found = attempt(() => client(config, context, last.client?.split(',')[0]), {})
  const [tested, ...others] = rows.filter((row): row is Row => !('next' in row))
  // Settings that cannot be read are corrected first: they may have the command.
  const unproven = attempt(() => detectChecks(root).checks.length === 0, false)
  const unprepared = unproven && !setup && !declaresSetup(config) && worktreesOn(config)
  const ready: Row[] = [
    ...(tested ? [tested] : []),
    ...(unprepared
      ? []
      : [
          {
            name: 'Worktrees',
            detail: !worktreesOn(config)
              ? 'off, so builds use your checkout'
              : setup
                ? `${setup.command}, from ${setup.source === 'declared' ? 'your settings' : setup.source}`
                : 'nothing to install',
          },
        ]),
    { name: 'Requests', detail: template ?? 'the built-in template' },
    ...others,
  ]
  const known = attempt(() => trackerRecipes(root, store, io.env), [])
  const queues = new Set(known.map(({ name }) => name))
  const choices = [
    ...(found.choice ? [found.choice] : []),
    ...attempt(() => [approvals(root, io.env, config)], []),
    ...(found.adapter ? models(config, io.env, found.adapter.id, last) : []),
    ...links(root, config),
    ...recipes(root, context, queues),
    ...attempt(() => format(root), []),
  ]
  const blocked = [
    ...rows.filter((row): row is Blocker => 'next' in row),
    ...(found.blocked ? [found.blocked] : []),
  ]
  const questions = attempt(
    () =>
      openQuestions(
        {
          flow: config?.flow === undefined && readUserConfig(store)?.flow === undefined,
          work: !worksAlready(root, io.env, config),
          clients: found.open ?? [],
          queue: resolveBindings(root, store).some(({ point }) => point === 'tasks.queue'),
          trackers: detectRecipes(context, [], [])
            .proposals.map(({ recipe }) => recipe)
            .filter((name) => queues.has(name)),
          onGithub: hostFor(root, io.env).id === 'github',
          walls: agentEnvironment(root, io.env) !== null,
          recipes: choices.find(({ name }) => name === 'recipes'),
          last,
        },
        known,
      ),
    [],
  )
  // Without a proposal, a project with known checks keeps the usual names for its first test.
  const tests =
    config?.['test-paths'] === undefined
      ? attempt(
          () => testFiles(projectFiles(root), testPaths(null, conventionsIn(root).tests)),
          null,
        )
      : null
  const project = unproven
    ? projectQuestions(commandsIn(root), unprepared, tests)
    : tests?.length
      ? [testsQuestion(tests)]
      : []
  const unknown =
    unproven || config?.['check-files'] !== undefined
      ? undefined
      : attempt(() => unfollowed(root, detectChecks(root).checks), undefined)
  if (unknown) project.push(decidesQuestion(unknown.command))
  const code = createHash('sha256')
    .update(JSON.stringify({ root, ready, choices, blocked, project, questions }))
    .digest('hex')
    .slice(0, 6)
  return { root, context, config, code, ready, choices, blocked, project, questions }
}
