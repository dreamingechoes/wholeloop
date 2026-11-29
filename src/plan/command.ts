// wl plan start | approve: create a spec for an idea and record the person's approval (#9).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import { describeBaseline } from '../build/baseline.js'
import { workingTree } from '../build/tree.js'
import { NO_CHECKS, requireRoot } from '../check/command.js'
import { detectChecks } from '../check/detect.js'
import { parse } from '../cli/args.js'
import type { Command } from '../cli/commands.js'
import { CliError, EXIT } from '../cli/errors.js'
import type { Io } from '../cli/io.js'
import { printJson } from '../cli/output.js'
import { remoteUrl } from '../shared/git.js'
import { storeRoot } from '../state/location.js'
import { findRun, latestBaseline } from '../state/runs.js'
import { appendEvent, newRunId, registerRepo, writeRunFile } from '../state/store.js'
import { approvalProblems, bodyHash, parseSpec, slugify, withFrontMatter } from './spec.js'
import { specPath, workDir } from './workspace.js'

const USAGE = 'wl plan start "<idea>" [--json] | wl plan approve <slug> [--json]'

function uniqueSlug(root: string, base: string): string {
  let slug = base
  for (let n = 2; existsSync(join(specPath(root, slug), '..')); n++) slug = `${base}-${n}`
  return slug
}

async function start(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } }, USAGE, true)
  const idea = positionals.join(' ').trim()
  if (!idea) throw new CliError(`Describe the idea in quotes.\nUsage: ${USAGE}`, EXIT.usage)
  const root = requireRoot(io.cwd)
  workDir(root)
  const slug = uniqueSlug(root, slugify(idea))
  const file = specPath(root, slug)
  // Only the folder is reserved: the agent writes the spec in one go from the template in the
  // skill, because a client must read an existing file before replacing it, which costs a call.
  mkdirSync(join(file, '..'), { recursive: true })

  const store = storeRoot(io.env)
  const run = newRunId(slug)
  registerRepo(store, root, remoteUrl(root))
  appendEvent(store, run, root, { type: 'plan.started', slug })

  let checks: { name: string; command: string }[] = []
  try {
    checks = detectChecks(root).checks
  } catch {
    // A broken config is reported by wl check; planning can still go ahead.
  }
  const names = [
    'AGENTS.md',
    ...Object.values(ADAPTERS).flatMap((adapter) => adapter.guidanceFiles),
  ]
  const guidance = names.find((name) => existsSync(join(root, name))) ?? null
  // Planning runs no checks, but a base check already recorded for this exact tree is worth
  // knowing. The tree is only computed when the repository has a recorded base check at all.
  const baseline = latestBaseline(store, root)
    ? latestBaseline(store, root, workingTree(root))
    : null
  if (values.json) {
    printJson(io, 'wholeloop/plan-start@1', { run, slug, spec: file, checks, guidance, baseline })
    return EXIT.ok
  }
  io.out(
    [
      `Spec: ${relative(io.cwd, file) || file}`,
      checks.length
        ? `Checks: ${checks.map((check) => `${check.name} (${check.command})`).join(', ')}`
        : NO_CHECKS,
      ...(baseline ? [describeBaseline(baseline, true)] : []),
      ...(guidance ? [`Guidance: ${guidance}`] : []),
      `Next: write the spec at that path, ask the person to approve it, then run wl plan approve ${slug}`,
    ].join('\n'),
  )
  return EXIT.ok
}

async function approve(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } }, USAGE, true)
  const slug = positionals[0]
  if (!slug || positionals.length > 1)
    throw new CliError(`Name one spec.\nUsage: ${USAGE}`, EXIT.usage)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const run = findRun(store, root, slug)
  const file = specPath(root, slug)
  if (!run)
    throw new CliError(
      `No plan named ${slug} here. Start one with wl plan start "<idea>".`,
      EXIT.refused,
    )
  if (!existsSync(file))
    throw new CliError(
      `Write the spec at ${file} first, then run wl plan approve ${slug}.`,
      EXIT.refused,
    )
  const text = readFileSync(file, 'utf8')
  const spec = parseSpec(text)
  const problems = approvalProblems(spec)
  if (problems.length)
    throw new CliError(
      `The spec cannot be approved yet:\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
      EXIT.refused,
    )
  const hash = bodyHash(spec)
  if (run.specHash === hash) {
    if (values.json)
      printJson(io, 'wholeloop/plan-approve@1', { run: run.id, slug, hash, changed: false })
    else io.out(`${slug} is already approved. Next: /wl-build ${slug}`)
    return EXIT.ok
  }
  const approvedText = withFrontMatter(text, {
    status: 'approved',
    approved: new Date().toISOString().slice(0, 10),
  })
  writeFileSync(file, approvedText)
  appendEvent(store, run.id, root, { type: 'plan.approved', hash })
  writeRunFile(store, run.id, 'spec.md', approvedText)
  if (values.json)
    printJson(io, 'wholeloop/plan-approve@1', { run: run.id, slug, hash, changed: true })
  else io.out(`Approved ${slug}. Next: /wl-build ${slug}`)
  return EXIT.ok
}

export const planCommand: Command = {
  summary: 'Start a spec for an idea, or approve it',
  async run(args, io) {
    const [sub, ...rest] = args
    if (sub === 'start') return start(rest, io)
    if (sub === 'approve') return approve(rest, io)
    throw new CliError(`Usage: ${USAGE}`, EXIT.usage)
  },
}
