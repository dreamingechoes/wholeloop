import { join } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import { clientModules } from '../../adapters/registry.js'
import { agentEnvironment, requireProjectEnvironment, secretProblem } from '../agent/environment.js'
import { resolveSession, sandboxNote } from '../agent/session.js'
import { skillInvoker } from '../agent/skill.js'
import { appSettings } from '../check/chosen.js'
import {
  CONFIG_PATH,
  RepositoryClientDeclaration,
  readConfig,
  unsharedConfig,
} from '../check/config.js'
import { formatCommand } from '../check/detect.js'
import { previewHeader } from '../check/settings/work.js'
import { oldFolders } from '../clean/old-folders.js'
import { guideProblems } from '../guides/command.js'
import { hostChoice, hostFor } from '../hosts/index.js'
import { resolveBindings } from '../integrations/bindings.js'
import { projectRunner } from '../integrations/project-runner.js'
import {
  detectRecipes,
  proposalLine,
  recipeCatalog,
  recipeSourceLine,
  recipesInUse,
} from '../integrations/recipes.js'
import { type Place, whereFrom, whoseDecisions } from '../person/place.js'
import { lastTrial, leaks } from '../policy/isolation.js'
import { restrictionLines } from '../policy/policy.js'
import { absent, turnEnv } from '../policy/variables.js'
import { angleFiles } from '../review/angle-files.js'
import { canRefuse } from '../rollout/exposure.js'
import { repositoryConflicts, repositoryPreferences, repositoryRules } from '../rules/inventory.js'
import { conflictLine } from '../rules/order.js'
import { unreadGuidance, unreadLines } from '../rules/unread.js'
import { choiceName } from '../run/choice.js'
import {
  angleSources,
  checkSourceLine,
  checkSourceOf,
  reviewSourceLine,
  reviewSourceOf,
  stepSourceLine,
  stepSourceName,
  stepSources,
} from '../run/choice-lines.js'
import {
  anglePlan,
  checksResearch,
  currentChoices,
  reviewModeOf,
  specAngles,
} from '../run/clients.js'
import { withoutSessions } from '../run/guard.js'
import { reachTool } from '../run/turn-tool.js'
import { blockers } from '../setup/look.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { repoRoot } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { findOnPath } from '../shared/path-command.js'
import { andList } from '../shared/text.js'
import { projectsRoot, storeRoot } from '../state/location.js'
import { reviewsAtWork } from '../state/reviews.js'
import { listRuns } from '../state/runs.js'
import { type InvalidEvent, invalidEventLine } from '../state/store.js'
import { probeWrite, writeRefusal } from '../state/writable.js'
import { leftoverLine, leftoverWorktrees } from '../status/leftover-worktrees.js'
import { chosenTemplates, templateAdvice } from '../templates/choice.js'
import { VERSION } from '../version.js'
import { type AccessResult, allowedIn, usesOwnFolder, withdrawFolder } from './access.js'
import type { AdapterContext, ClientAdapter, Scope } from './adapter.js'
import { installClient, installedLines, refusedText, ruleFile, skillsState } from './client.js'
import { clientStatus } from './client-status.js'
import { adapterContext } from './context.js'
import { type Checked, type Finding, published, type Ready, shortLines } from './doctor-lines.js'
import { readRecord, uninstallFiles } from './files.js'

function adapterFor(id: string | undefined, usage: string): ClientAdapter {
  const adapter = id && Object.hasOwn(ADAPTERS, id) ? ADAPTERS[id] : undefined
  const failure = clientModules().find((module) => module.id === id && !module.loaded)
  if (failure)
    throw new CliError(
      `The client module ${id} failed: ${failure.findings
        .filter(({ ok }) => !ok)
        .map(({ name }) => name)
        .join(', ')}.`,
      EXIT.refused,
      `run wl doctor ${id} to inspect the module.`,
    )
  if (!adapter) throw usageError(`Name a client: ${Object.keys(ADAPTERS).join(', ')}.`, usage)
  return adapter
}

function scopeOf(value: string | undefined, ctx: AdapterContext): Scope {
  const scope = (value ?? 'user') as Scope
  if (scope !== 'user' && scope !== 'project')
    throw new CliError(
      '--scope is user or project.',
      EXIT.usage,
      'run it again with --scope user or --scope project.',
    )
  if (scope === 'project' && !ctx.root)
    throw new CliError(
      'Project scope needs a git repository.',
      EXIT.refused,
      'ask the person to run it inside the repository, or use --scope user.',
    )
  return scope
}

const accessJson = ({ status, file, folder, ...rest }: AccessResult) => ({
  status,
  file,
  folder,
  ...('entry' in rest ? { entry: rest.entry } : {}),
  ...('lines' in rest ? { lines: rest.lines } : {}),
})

const INSTALL_USAGE = 'wl install <client> [--scope user|project] [--json]'
const UNINSTALL_USAGE = 'wl uninstall <client> [--scope user|project] [--json]'
const DOCTOR_USAGE = 'wl doctor [<client> | --all] [--json]'

export const installCommand: Command = {
  summary: 'Install the skills into a coding agent',
  usage: [INSTALL_USAGE],
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      { scope: { type: 'string' }, json: { type: 'boolean' } },
      INSTALL_USAGE,
      true,
    )
    const adapter = adapterFor(positionals[0], INSTALL_USAGE)
    const ctx = adapterContext(io)
    const scope = scopeOf(values.scope, ctx)
    const installed = installClient(adapter, scope, ctx)
    const { dir, result, settings, rule: matchedRule, access } = installed
    const {
      skill,
      args: skillArgs,
      command,
    } = skillInvoker(io.env, ctx.root, adapter)('wl-plan', '<idea>')
    if (values.json) {
      printJson(io, 'wholeloop/install@1', {
        client: adapter.id,
        scope,
        dir,
        ...result,
        settings,
        rule: adapter.rule,
        ...(matchedRule && matchedRule !== settings ? { ruleFile: matchedRule } : {}),
        ...(result.status === 'refused' ? {} : { skill, args: skillArgs }),
        ...(access ? { access: accessJson(access) } : {}),
        ...(result.status !== 'refused' && adapter.installNotes
          ? { notes: adapter.installNotes }
          : {}),
      })
      return result.status === 'refused' ? EXIT.refused : EXIT.ok
    }
    if (result.status === 'refused') {
      io.err(`${refusedText(installed)}\nMove them aside, then run wl install ${adapter.id} again.`)
      return EXIT.refused
    }
    io.out(installedLines(adapter, installed, ctx, command).join('\n'))
    return EXIT.ok
  },
}

export const uninstallCommand: Command = {
  summary: 'Remove the skills that wl install wrote',
  usage: [UNINSTALL_USAGE],
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      { scope: { type: 'string' }, json: { type: 'boolean' } },
      UNINSTALL_USAGE,
      true,
    )
    const adapter = adapterFor(positionals[0], UNINSTALL_USAGE)
    const ctx = adapterContext(io)
    const scope = scopeOf(values.scope, ctx)
    const dir = adapter.skillsDir(scope, ctx)
    const added = readRecord(dir)?.access
    const result = uninstallFiles(dir)
    const access = added && { file: added.file, status: withdrawFolder(added) }
    if (values.json) {
      printJson(io, 'wholeloop/uninstall@1', {
        client: adapter.id,
        scope,
        dir,
        installed: Boolean(result),
        ...result,
        ...(access ? { access } : {}),
      })
      return EXIT.ok
    }
    if (!result) {
      io.out(`Nothing to remove: wholeloop is not installed for ${adapter.label} (${scope} scope).`)
      return EXIT.ok
    }
    const lines = [
      `Removed ${result.removed.length} wholeloop files for ${adapter.label} (${scope} scope).`,
    ]
    for (const path of result.kept)
      lines.push(`Kept ${join(dir, path)}: it was edited after installation.`)
    if (access)
      lines.push(
        access.status === 'removed'
          ? `Removed the access to ${added.folder} from ${access.file}.`
          : `Kept ${access.file}: the entry for ${added.folder} was edited after installation. Remove it by hand if you do not want it.`,
      )
    io.out(lines.join('\n'))
    return EXIT.ok
  },
}

/** Each bound tool, as a turn of wl would find it. Only when asked for one client: it starts servers. */
async function toolFindings(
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

export const doctorCommand: Command = {
  summary: 'Check that wl, the skills and the store are ready',
  usage: [DOCTOR_USAGE],
  async run(args, io) {
    const { values, positionals } = parse(
      args,
      { all: { type: 'boolean' }, json: { type: 'boolean' } },
      DOCTOR_USAGE,
      true,
    )
    if (positionals.length > 1) throw usageError('Name at most one client.', DOCTOR_USAGE)
    const ctx = adapterContext(io)
    const checkout = repoRoot(io.cwd)
    for (const root of new Set([ctx.root, checkout])) {
      if (!root) continue
      try {
        readConfig(root)
      } catch (error) {
        if (error instanceof RepositoryClientDeclaration)
          throw new CliError(
            error.message,
            EXIT.refused,
            'remove the repository declaration and configure the trusted module personally.',
          )
      }
    }
    const modules = clientModules().filter(
      (module) => !positionals.length || module.id === positionals[0],
    )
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
    if (positionals.length && modules.some((module) => !module.loaded)) {
      if (values.json)
        printJson(io, 'wholeloop/doctor@1', {
          ok: false,
          findings: published(findings),
          clientModules: modules,
        })
      else
        io.out(
          findings.map(({ name, ok, detail }) => `${ok ? '✓' : '✗'} ${name}  ${detail}`).join('\n'),
        )
      return EXIT.negative
    }
    const selected = positionals.length ? adapterFor(positionals[0], DOCTOR_USAGE) : null
    const [major = 0, minor = 0] = process.versions.node.split('.').map(Number)
    if (major < 22 || (major === 22 && minor < 13))
      findings.push({
        name: 'Node.js',
        ok: false,
        detail: `${process.versions.node}. Install Node.js 22.13 or newer and run wl doctor again.`,
      })
    const wl = findOnPath('wl', io.env)
    findings.push({
      name: 'wl',
      ok: Boolean(wl),
      detail: wl
        ? `${wl} (${VERSION})`
        : 'not on PATH; run npm install -g wholeloop (or npm link in a clone)',
    })
    const installed: Ready['clients'] = []
    for (const adapter of selected ? [selected] : Object.values(ADAPTERS)) {
      let needsFolder = false
      for (const scope of ['user', 'project'] as const) {
        if (scope === 'project' && !ctx.root) continue
        const state = skillsState(adapter, scope, ctx)
        if (!state) {
          findings.push({
            name: `${adapter.id} ${scope}`,
            ok: true,
            detail: 'skills not installed',
            absent: true,
          })
          continue
        }
        const { dir, record, edited, missing, older, changed } = state
        const reinstall = `run wl install ${adapter.id}${scope === 'project' ? ' --scope project' : ''}`
        findings.push({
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
        })
        const settings = adapter.settingsFile(scope, ctx)
        const matchedRule = ruleFile(adapter, scope, ctx, settings)
        findings.push({
          name: `${adapter.id} ${scope} rule`,
          ok: Boolean(matchedRule),
          detail: matchedRule
            ? `${adapter.rule} in ${matchedRule}`
            : `add ${adapter.ruleSnippet} to ${settings}`,
        })
        needsFolder = true
      }
      if (needsFolder)
        installed.push({
          id: adapter.id,
          parts: ['rule', ...(adapter.folderAccess && usesOwnFolder(ctx.root) ? ['folder'] : [])],
        })
      if (needsFolder && adapter.folderAccess && usesOwnFolder(ctx.root)) {
        const allowed = allowedIn(adapter, ctx)
        const folder = projectsRoot(io.env)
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
    const store = storeRoot(io.env)
    let refused: CliError | null = null
    try {
      probeWrite(store)
    } catch (error) {
      refused = writeRefusal(error, io.env, sandboxNote(io.env))
      if (!refused) throw error
    }
    findings.push({
      name: 'store',
      ok: !refused,
      detail: refused?.message ?? store,
      ...(refused ? { next: refused.next } : {}),
    })
    const missing = selected ? [] : absent(turnEnv(ctx.root, store), io.env)
    if (missing.length)
      findings.push({
        name: 'turn-env',
        ok: false,
        detail: `${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} not set here, so a turn without you would not receive ${missing.length === 1 ? 'it' : 'them'}`,
        next: 'set it in your shell, or change the list with wl config set turn-env <names>',
      })
    let headless: ReturnType<typeof stepSources> = []
    let review: ReturnType<typeof reviewSourceOf> = null
    let research: ReturnType<typeof checkSourceOf> = null
    let angles: ReturnType<typeof angleSources> | null = null
    try {
      if (!selected) {
        const choices = currentChoices(ctx.root, store, io.env)
        headless = stepSources(choices)
        const mode = reviewModeOf(ctx.root, store)
        review = reviewSourceOf(choices, mode === 'on')
        if (mode === 'angles') angles = angleSources(anglePlan(ctx.root, store, io.env))
        research = checkSourceOf(choices, checksResearch(ctx.root, store))
      }
    } catch {
      // A config that cannot be read has its own error elsewhere.
    }
    const shown = [
      ...headless.map((source) => ({
        source,
        name: `headless ${stepSourceName(source)}`,
        line: stepSourceLine(source),
      })),
      ...(review
        ? [{ source: review, name: 'headless review', line: reviewSourceLine(review) }]
        : []),
      ...(angles
        ? [
            ...angles.angles.map((source) => ({ source, name: `review, ${source.angle}` })),
            { source: angles.refuter, name: 'review, second look' },
          ].map((shown) => ({
            ...shown,
            line: stepSourceLine({ step: 'build', ...shown.source }),
          }))
        : []),
      ...(research
        ? [{ source: research, name: 'check of a brief', line: checkSourceLine(research) }]
        : []),
    ]
    const steps: Ready['steps'] = []
    for (const { source, name, line } of shown) {
      const ready = Object.hasOwn(ADAPTERS, source.client) && findOnPath(source.client, io.env)
      // Nobody chose the default client, so the person may not know that another can take its place.
      const hint = /[-.]client in /.test(source.clientFrom) ? '' : ', and wl setup proposes another'
      findings.push({
        name,
        ok: Boolean(ready),
        detail: `${line}${ready ? '' : `; ${source.client} is not on your PATH${hint}`}`,
        ...(ready
          ? {}
          : { next: `install ${source.client}, or choose another with wl config set` }),
      })
      if (ready)
        steps.push({
          step: `the ${name.replace(/^headless /, '')}`,
          choice: source.model ? choiceName(source) : source.client,
        })
    }
    const preview = previewFinding(ctx.root, io.env)
    if (preview) findings.push(preview)
    if (ctx.root) findings.push(formatFinding(ctx.root), ...folderFindings(ctx.root, store))
    const resolved = resolveSession(io.env)
    const session = resolved && {
      ...resolved,
      ignored: resolved.ignored.map((candidate) => ({
        ...candidate,
        variables:
          ADAPTERS[candidate.client]?.environment.sessionVariables.filter((name) => io.env[name]) ??
          [],
      })),
    }
    const targeted = selected ? clientStatus(selected, ctx, session) : null
    if (targeted) findings.push(...targeted.findings)
    if (selected && ctx.root) findings.push(...(await toolFindings(selected, ctx, io)))
    const invalidEvents: InvalidEvent[] = []
    let leftovers: ReturnType<typeof leftoverWorktrees> = []
    try {
      const runs = listRuns(store, { repo: ctx.root ?? undefined, invalidEvents })
      if (ctx.root && !selected)
        leftovers = leftoverWorktrees(ctx.root, runs, io.cwd, reviewsAtWork(store, ctx.root))
    } catch {
      // Without the store, a checkout in use could look unowned. The store finding is above.
    }
    for (const invalid of invalidEvents)
      findings.push({
        name: 'store event',
        ok: false,
        detail: invalidEventLine(invalid),
        next: 'correct or remove that line. wl still reads the others',
      })
    let proposals: ReturnType<typeof detectRecipes>['proposals'] = []
    let catalog = recipeCatalog(ctx.root, store).sources
    if (ctx.root) {
      try {
        const detected = detectRecipes(
          ctx,
          resolveBindings(ctx.root, store),
          selected ? [selected] : undefined,
        )
        proposals = detected.proposals
        catalog = detected.recipeCatalog
      } catch {
        // Recipe suggestions remain optional when config needs repair.
      }
    }
    for (const recipe of catalog.filter((entry) => !entry.valid))
      findings.push({
        name: `recipe ${recipe.name}`,
        ok: false,
        detail: recipeSourceLine(recipe),
        next: `correct ${recipe.file ?? 'the recipe'}, or remove it`,
      })
    // A recipe that nobody uses here can lack its key. One that is bound would fail when it is needed.
    let used = new Set<string>()
    try {
      if (checkout) used = new Set(recipesInUse(checkout, store).map(({ recipe }) => recipe))
    } catch {
      // Settings that cannot be read have a finding of their own.
    }
    for (const { name, missing } of catalog)
      if (missing && used.has(name))
        findings.push({
          name: `recipe ${name}`,
          ok: false,
          detail: `${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} missing in this environment`,
          next: 'set what is missing where wl runs, and never in a file of the repository',
        })
    if (checkout) {
      try {
        const runner = projectRunner(checkout, io.env)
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
    }
    if (checkout) {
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
      try {
        const environment = agentEnvironment(checkout, io.env)
        if (environment) {
          requireProjectEnvironment(environment, checkout, io.env)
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
    }
    if (checkout) {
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
      for (const { file, problem, kind } of (['review', 'plan'] as const).flatMap((kind) =>
        angleFiles(checkout, io.env, undefined, kind).broken.map((one) => ({ ...one, kind })),
      ))
        findings.push({
          name: `${kind} angle ${file}`,
          ok: false,
          detail: `cannot be used: ${problem}`,
        })
      try {
        // A broken file has its own line, chosen or not.
        for (const problem of anglePlan(checkout, store, io.env).problems)
          if (!problem.startsWith('The angle in '))
            findings.push({ name: 'review-angles', ok: false, detail: problem })
        for (const problem of specAngles(checkout, store, io.env).problems)
          if (!problem.startsWith('The angle in '))
            findings.push({ name: 'plan-angles', ok: false, detail: problem })
      } catch {
        // Settings that cannot be read have their own error.
      }
      try {
        for (const { file, problem } of guideProblems(checkout, store, io.env))
          findings.push({ name: `guide ${file}`, ok: false, detail: `cannot be used: ${problem}` })
      } catch {
        // Settings that cannot be read have their own error.
      }
      for (const { document, choice } of chosenTemplates(checkout, io.env))
        findings.push({
          name: `${document} template`,
          ok: !choice.problem,
          detail: templateAdvice(document, choice) || `${choice.file ?? 'built-in'}`,
        })
    }
    const choice = checkout ? hostChoice(checkout) : null
    const codeHost =
      checkout && choice
        ? {
            host: choice.id,
            hostSource: choice.source,
            hostSignedIn: hostFor(checkout, io.env).signedIn(),
          }
        : undefined
    // The same reading as wl setup, so that both name the same things in the way of a change.
    if (ctx.root && !selected)
      for (const { name, detail, next } of blockers(ctx.root, io, codeHost?.hostSignedIn))
        findings.push({ name: name.toLowerCase(), ok: false, detail: `${detail} Next: ${next}` })
    const place = whereFrom(io)
    const ok = findings.every((finding) => finding.ok)
    const width = Math.max(...findings.map((finding) => finding.name.length))
    const rules = checkout ? repositoryRules(checkout, io.env) : []
    const conflicts = checkout ? repositoryConflicts(checkout, io.env, rules) : []
    const unread = checkout
      ? unreadGuidance(checkout, rules, repositoryPreferences(checkout, io.env).approvals.value)
      : []
    const policyRestrictions = checkout ? restrictionLines(checkout, io) : []
    if (values.json)
      printJson(io, 'wholeloop/doctor@1', {
        ok,
        findings: published(findings),
        ...codeHost,
        ...(checkout ? { rules } : {}),
        ...(conflicts.length ? { conflicts } : {}),
        ...(unread.length ? { unreadRules: unread } : {}),
        ...(policyRestrictions.length ? { policyRestrictions } : {}),
        ...(proposals.length ? { recipes: proposals } : {}),
        recipeCatalog: catalog,
        ...(headless.length ? { headless } : {}),
        ...(review ? { headlessReview: review } : {}),
        ...(angles ? { reviewAngles: angles.angles, reviewRefuter: angles.refuter } : {}),
        ...(research ? { researchCheck: research } : {}),
        ...(modules.length ? { clientModules: modules } : {}),
        ...(invalidEvents.length ? { invalidEvents } : {}),
        ...(session && !selected ? { session } : {}),
        ...(selected
          ? {}
          : {
              decisions: {
                from: place.is,
                ...(place.is === 'client' ? { program: place.program } : {}),
              },
            }),
        ...(targeted
          ? {
              client: {
                ...targeted.client,
                installation: published(findings).filter((finding) =>
                  finding.name.startsWith(`${targeted.client.id} `),
                ),
              },
            }
          : {}),
        ...(leftovers.length ? { leftoverWorktrees: leftovers } : {}),
      })
    else if (!selected && !values.all)
      io.out(
        shortLines(findings, notes({ conflicts, unread, leftovers, policyRestrictions, place }), {
          ...(place.is === 'session' || place.is === 'terminal'
            ? { decisions: whoseDecisions(place) }
            : {}),
          version: VERSION,
          store: tilde(store, io.env),
          clients: installed,
          steps,
          ...(checkout
            ? {
                repository: {
                  host: codeHost?.hostSignedIn ? codeHost.host : null,
                  rules: rules.length,
                },
              }
            : {}),
          recipes: {
            loaded: catalog.filter((entry) => entry.valid && entry.loaded).length,
            proposed: proposals.length,
          },
        }).join('\n'),
      )
    else
      io.out(
        [
          ...findings.map(
            (finding) =>
              `${finding.ok ? (values.all && finding.absent ? '·' : '✓') : '✗'} ${finding.name.padEnd(width)}  ${finding.detail}`,
          ),
          ...(codeHost
            ? [
                `Code host: ${codeHost.host} (${codeHost.hostSource}), CLI ${codeHost.hostSignedIn ? 'signed in' : 'not signed in'}.`,
              ]
            : []),
          ...(checkout
            ? [
                `Rules: ${rules.length} ${rules.length === 1 ? 'source' : 'sources'} in the repository. Run wl rules to list them.`,
              ]
            : []),
          ...leftovers.map(leftoverLine),
          ...conflicts.map(conflictLine),
          ...unreadLines(unread),
          ...policyRestrictions,
          ...(session && !selected
            ? [
                `Session: ${session.client ? `${session.client} ${session.id}` : 'unknown'} (${session.reason})`,
                ...session.ignored.map(
                  ({ client, id, variables }) =>
                    `Ignored: ${client} ${id} (${variables.join(', ') || 'session variable'})`,
                ),
              ]
            : []),
          ...(selected ? [] : [`Decisions from here: ${whoseDecisions(place)}`]),
          ...(targeted?.client.permissions.length
            ? ['Permissions', ...targeted.client.permissions]
            : []),
          ...catalog.filter((entry) => entry.valid).map(recipeSourceLine),
          ok
            ? 'Everything is in place.'
            : `Fix the items marked ✗, then run wl doctor${selected ? ` ${selected.id}` : ''} again.`,
          ...proposals.map(proposalLine),
        ].join('\n'),
      )
    return ok ? EXIT.ok : EXIT.negative
  },
}

/** The store as the person writes it, so that its line stays short. */
const tilde = (path: string, env: NodeJS.ProcessEnv) =>
  env.HOME && path.startsWith(`${env.HOME}/`) ? `~${path.slice(env.HOME.length)}` : path

/** What the full list says in several lines each, as one line with the command that shows them. */
function notes(found: {
  conflicts: unknown[]
  unread: ReturnType<typeof unreadGuidance>
  leftovers: unknown[]
  policyRestrictions: string[]
  place: Place
}): [string, string][] {
  const several = (amount: number, one: string, more: string) =>
    `${amount} ${amount === 1 ? one : more}`
  const { conflicts, unread, leftovers, policyRestrictions, place } = found
  return [
    ...(place.is === 'client' || place.is === 'nowhere'
      ? [['decisions', whoseDecisions(place)] as [string, string]]
      : []),
    ...(conflicts.length
      ? [
          [
            'rules',
            `${several(conflicts.length, 'rule has', 'rules have')} two sources that disagree. wl rules shows which one wins.`,
          ] as [string, string],
        ]
      : []),
    ...(unread.length
      ? [
          [
            'guidance',
            `${several(unread.length, 'sentence reads', 'sentences read')} like a rule that wl does not follow. wl rules shows ${unread.length === 1 ? 'it' : 'them'}.`,
          ] as [string, string],
        ]
      : []),
    ...(leftovers.length
      ? [
          [
            'worktrees',
            `${several(leftovers.length, 'is', 'are')} left over from earlier builds. wl status shows how to remove ${leftovers.length === 1 ? 'it' : 'them'}.`,
          ] as [string, string],
        ]
      : []),
    ...policyRestrictions.map((line): [string, string] => [
      'policy',
      line.replace(/^Policy: /, ''),
    ]),
  ]
}

/**
 * The header rehearsals send to a protected preview (#245): which one and whether its variable is
 * set in this environment, never its value. A broken config is wl check's to report.
 */
/** The format command wl check --for runs before the checks (#259), so the person can see it. */
function formatFinding(root: string): Checked {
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
function folderFindings(root: string, store: string): Checked[] {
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

function previewFinding(root: string | null, env: NodeJS.ProcessEnv): Finding | null {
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
