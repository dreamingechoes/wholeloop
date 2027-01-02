// wl doctor: whether wl, the skills, the store and this repository are ready, and what to correct.
import { RepositoryClientDeclaration, readConfig } from '../check/config.js'
import { hostChoice, hostFor } from '../hosts/index.js'
import type { AdapterContext } from '../install/adapter.js'
import { adapterFor } from '../install/chosen.js'
import { adapterContext } from '../install/context.js'
import { blockers } from '../setup/look.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { repoRoot } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { storeRoot } from '../state/location.js'
import { reviewsAtWork } from '../state/reviews.js'
import { listRuns } from '../state/runs.js'
import { type InvalidEvent, invalidEventLine } from '../state/store.js'
import { leftoverWorktrees } from '../status/leftover-worktrees.js'
import { clientStatus } from './client-status.js'
import { installedFindings, moduleFindings, programFindings, toolFindings } from './clients.js'
import { type Checked, published } from './lines.js'
import { folderFindings, formatFinding, previewFinding, projectFindings } from './project.js'
import { readRecipes, recipeFindings } from './recipes.js'
import { type Report, reportFull, reportJson, reportShort } from './report.js'
import { sessionOf } from './session.js'
import { chosenSources, stepFindings, storeFindings, variableFindings } from './steps.js'

const DOCTOR_USAGE = 'wl doctor [<client> | --all] [--json]'

/** A repository cannot choose which code of a client runs, so nothing else is looked at before that. */
function requireTrustedClients(ctx: AdapterContext, checkout: string | null) {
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
}

/** The runs of the store that cannot be read, and the worktrees that no run uses. */
function runFindings(ctx: AdapterContext, store: string, io: Io, all: boolean) {
  const findings: Checked[] = []
  const invalidEvents: InvalidEvent[] = []
  let leftovers: ReturnType<typeof leftoverWorktrees> = []
  try {
    const runs = listRuns(store, { repo: ctx.root ?? undefined, invalidEvents })
    if (ctx.root && all)
      leftovers = leftoverWorktrees(ctx.root, runs, io.cwd, reviewsAtWork(store, ctx.root))
  } catch {
    // Without the store, a checkout in use could look unowned. The store finding is above.
  }
  for (const invalid of invalidEvents)
    findings.push({
      name: 'store event',
      ok: false,
      detail: invalidEventLine(invalid),
      next: invalid.cut
        ? 'remove that line if you do not want to read this again. Nothing else was lost'
        : 'correct or remove that line. wl still reads the others',
    })
  return { findings, invalidEvents, leftovers }
}

export const doctorCommand: Command = {
  summary: 'Check that wl, the skills and the store are ready',
  forms: [
    {
      usage: DOCTOR_USAGE,
      schemas: ['doctor@1'],
      does: 'Say whether wl, its skills and its store are ready, and what to do about each problem.',
      example: 'wl doctor',
    },
  ],
  options: {
    '<client>': 'Look at one client in more detail, such as whether its records can be read.',
    all: 'Look at every client and at what is optional too, such as tools and left worktrees.',
  },
  negative: 'Something needs your attention.',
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
    requireTrustedClients(ctx, checkout)
    const { modules, findings } = moduleFindings(positionals[0])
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
    const store = storeRoot(io.env)
    const skills = installedFindings(selected, ctx, io.env)
    const sources = chosenSources(ctx.root, store, io.env, !selected)
    const ready = stepFindings(sources, io.env)
    const preview = previewFinding(ctx.root, io.env)
    const session = sessionOf(io.env)
    const targeted = selected ? clientStatus(selected, ctx, session) : null
    const runs = runFindings(ctx, store, io, !selected)
    const { proposals, catalog } = readRecipes(ctx, store, selected)
    findings.push(
      ...programFindings(io.env),
      ...skills.findings,
      ...storeFindings(store, io.env),
      ...(selected ? [] : variableFindings(ctx.root, store, io.env)),
      ...ready.findings,
      ...(preview ? [preview] : []),
      ...(ctx.root ? [formatFinding(ctx.root), ...folderFindings(ctx.root, store)] : []),
      ...(targeted?.findings ?? []),
      ...(selected && ctx.root ? await toolFindings(selected, ctx, io) : []),
      ...runs.findings,
      ...recipeFindings(catalog, checkout, store),
      ...(checkout ? projectFindings(checkout, store, io.env) : []),
    )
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
    const report: Report = {
      ...{ io, findings, selected, checkout, store, modules, sources, proposals, catalog },
      ...{ session, targeted, codeHost, installed: skills.installed, steps: ready.steps },
      ...{ invalidEvents: runs.invalidEvents, leftovers: runs.leftovers, all: Boolean(values.all) },
    }
    if (values.json) reportJson(report)
    else if (!selected && !values.all) reportShort(report)
    else reportFull(report)
    return findings.every(({ ok }) => ok) ? EXIT.ok : EXIT.negative
  },
}
