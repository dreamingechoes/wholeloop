// Starts the plan of a change or of an initiative, for a person, for a run and for the factory.

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { type SkillInvoker, setupPrompt, skillInvoker } from '../agent/skill.js'
import { describeBaseline } from '../build/baseline.js'
import { requireActiveRun } from '../build/context.js'
import { workingTree } from '../build/tree.js'
import {
  type AppSettings,
  approvalsLevel,
  appSettings,
  readConfig,
  siteOrigin,
} from '../check/config.js'
import { detectChecks } from '../check/detect.js'
import { NO_CHECKS } from '../check/report.js'
import type { maintenanceOrigin } from '../contracts/maintenance.js'
import type { trackerItem } from '../contracts/policy.js'
import type { Value } from '../contracts/schema.js'
import type { signalOrigin } from '../contracts/signals.js'
import { type BriefOrigin, briefLines, briefOrigin, finishedBrief } from '../discover/from-brief.js'
import { type FramedProblem, framedLines, framedProblem, goProblem } from '../frame/plan-from.js'
import { ATTEMPT_FILE, startAttempt } from '../goal/brief.js'
import { guideStart, handGuide, pickGuide } from '../guides/give.js'
import { hostFor } from '../hosts/index.js'
import { noticeAccess } from '../install/access.js'
import { englishList } from '../install/client.js'
import { handoffLines, repositoryHandoffs } from '../integrations/repository-skill.js'
import { followLessons } from '../learn/adopted.js'
import { type ImpactRow, impactTable } from '../learn/impact.js'
import { withLessonFiles } from '../learn/lesson-file.js'
import { type Lesson, startLines } from '../learn/lessons.js'
import { ask, HEADLESS } from '../policy/policy.js'
import { repairFrom, repairLines } from '../product-errors/repair.js'
import { publishedIssue } from '../publication/reference.js'
import {
  guidanceFile,
  repositoryPreferences,
  rulesFor,
  rulesLines,
  rulesPayload,
} from '../rules/inventory.js'
import { specGate } from '../run/clients.js'
import { blockers } from '../setup/look.js'
import { parse } from '../shared/args.js'
import { count } from '../shared/count.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { changedFiles, remoteUrl } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { parseIssue } from '../shared/issue-number.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import type { AdoptedLesson, AfterRun, Slice } from '../state/events.js'
import { storeRoot } from '../state/location.js'
import type { RunState } from '../state/project.js'
import { findRun, latestBaseline, listRuns, noRunNamed } from '../state/runs.js'
import { appendEvent, newRunId, readRunFile, registerRepo, writeRunFile } from '../state/store.js'
import { planTemplate } from '../templates/choice.js'
import { TEMPLATE_FILE } from '../templates/sections.js'
import {
  initiativePath,
  openWorkFolder,
  shownPath,
  specPath,
  workFolder,
} from '../workspace/paths.js'
import { configuredBudget, writingLine, writingMedian } from './budget.js'
import { difficultyText } from './difficulty.js'
import { planFile } from './document.js'
import { type SliceOf, sliceCommand, sliceLine, sliceRuns, waitingFor } from './initiative.js'
import { readIssue, trackerIssueNumber } from './issue.js'
import { type KeptCheck, keptCandidates, keptLines } from './kept.js'
import {
  branchName,
  DEFAULT_BRANCH_PATTERN,
  isWorkType,
  slugProblem,
  typeProblem,
} from './naming.js'
import { hasPrd, PRD_DRAFT_HASH, prdDraft, slicePrd, slicePrdLines } from './prd.js'
import { bodyHash, parseSpec } from './spec.js'

export const START_USAGE =
  'wl plan start <slug> [--type <type>|initiative] [--issue <n>] [--from <problem>|<brief>] [--after <slug> [--error <id>]] [--for <goal>] [--lesson <id>] [--in <initiative>] [--prd <path>] [--guide <name>] "<idea>" [--json]'

/**
 * A plan can be written without checks or a code host, but the change it leads to cannot end. A
 * request that was opened here before proves the sign-in, which is the slow part to ask for.
 */
function noticeBlockers(io: Io, root: string, runs: readonly RunState[]): void {
  if (io.env[HEADLESS]) return
  const found = blockers(root, io, runs.some(({ pr }) => pr) || undefined)
  if (found.length)
    io.err(
      `In the way of this change: ${englishList(found.map(({ name }) => name.toLowerCase()))}. ${setupPrompt(io.env, root)} says how to solve it.`,
    )
}

export async function startPlan(
  args: string[],
  io: Io,
  source: {
    tracker?: Value<typeof trackerItem>
    integrationBase?: string
    requeuedFrom?: RunState['requeuedFrom']
    chosen?: string
    /** Runs that the code host says are merged, before anybody recorded the release. */
    merged?: readonly string[]
    /** The task has no criteria, and the plan proposes them. */
    proposes?: boolean
    sliceSlug?: string
    maintenance?: Value<typeof maintenanceOrigin>
    signal?: Value<typeof signalOrigin>
    /** The policy that starts an attempt of a goal. */
    goalPolicy?: string
  } = {},
): Promise<number> {
  const { values, positionals } = parse(
    args,
    {
      type: { type: 'string' },
      issue: { type: 'string' },
      after: { type: 'string' },
      error: { type: 'string' },
      lesson: { type: 'string' },
      for: { type: 'string' },
      in: { type: 'string' },
      from: { type: 'string' },
      prd: { type: 'string' },
      guide: { type: 'string' },
      json: { type: 'boolean' },
    },
    START_USAGE,
    true,
  )
  // A slice carries its initiative's problem; a lesson or a follow-up has its own origin (#244).
  if (
    values.from !== undefined &&
    (values.in !== undefined || values.lesson !== undefined || values.after !== undefined)
  )
    throw usageError(
      'A plan starts from one origin: drop --in, --lesson and --after with --from. A slice carries the problem or brief of its initiative.',
      START_USAGE,
    )
  if (values.error !== undefined && (!values.after || values.lesson !== undefined))
    throw usageError(
      'Name the released change that the error comes from with --after, and no lesson.',
      START_USAGE,
    )
  if (values.error !== undefined && (values.type ?? 'fix') !== 'fix')
    throw usageError(
      'A plan that starts from an error is a fix: drop --type or use --type fix.',
      START_USAGE,
    )
  if (
    values.for !== undefined &&
    [values.after, values.lesson, values.in, values.prd].some((other) => other !== undefined)
  )
    throw usageError(
      'An attempt of a goal starts from its history: drop --after, --lesson, --in and --prd with --for.',
      START_USAGE,
    )
  if (values.for !== undefined && values.type === 'initiative')
    throw usageError('An attempt of a goal is one change: drop --type initiative.', START_USAGE)
  if (values.type === 'initiative') {
    if (values.guide !== undefined)
      throw usageError('An initiative has one guide, for every model: drop --guide.', START_USAGE)
    return startInitiative(values, positionals, io)
  }
  if (values.prd !== undefined)
    throw usageError('--prd imports a document for --type initiative.', START_USAGE)
  const [slug = '', ...words] = positionals
  // The title of the error is not a name for the work, because anybody can have written it.
  const idea =
    words.join(' ').trim() ||
    (values.error === undefined ? '' : `Fix error ${values.error} of ${values.after}`)
  const badSlug = slugProblem(slug)
  if (badSlug) throw usageError(badSlug, START_USAGE)
  if (!idea) throw usageError('Describe the idea in quotes after the slug.', START_USAGE)
  if (values.in !== undefined && (values.lesson !== undefined || values.after !== undefined))
    throw usageError(
      'A slice is planned from its initiative: drop --lesson and --after, or plan it as its own change without --in.',
      START_USAGE,
    )
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  requireFreeSlug(store, root, slug)
  const aim = values.for === undefined ? null : startAttempt({ root, store }, values.for, io)
  const slice =
    values.in === undefined
      ? null
      : sliceToStart(
          store,
          root,
          values.in,
          source.sliceSlug ?? slug,
          source.integrationBase,
          source.requeuedFrom?.run,
          source.merged,
        )
  const prd = slice ? approvedSlicePrd(store, slice.initiative, slice.slice) : null
  if (slice && values.type !== undefined && values.type !== slice.slice.type)
    throw usageError(
      `${values.in} lists ${slug} as ${slice.slice.type}: drop --type or use --type ${slice.slice.type}.`,
      START_USAGE,
    )
  // A lesson becomes a line of the repository's guidance, which is documentation (#117).
  const workType =
    values.type ??
    slice?.slice.type ??
    (values.lesson !== undefined ? 'docs' : values.error !== undefined ? 'fix' : 'feat')
  if (!isWorkType(workType)) throw usageError(typeProblem(workType) ?? '', START_USAGE)
  if (values.lesson !== undefined && workType !== 'docs')
    throw usageError(
      'A lesson run changes the repository guidance, so its type is docs: drop --type or use --type docs.',
      START_USAGE,
    )
  const issue = source.tracker
    ? (trackerIssueNumber(root, io.env, source.tracker) ?? parseIssue(source.tracker.id))
    : values.issue === undefined
      ? publishedIssue(slice?.initiative, slice?.slice.slug)
      : parseIssue(values.issue)
  if (values.issue !== undefined && issue === null)
    throw usageError('The issue must be a positive number, such as --issue 42.', START_USAGE)
  const file = specPath(root, slug)
  // A silent suffix would hide the clash, so an existing name is the person's call.
  const folder = shownPath(io.cwd, dirname(file))
  if (existsSync(dirname(file)))
    throw new CliError(
      `A spec named ${slug} already exists at ${folder}.`,
      EXIT.refused,
      `choose another slug, or ask the person whether ${folder} can be removed because its work is finished.`,
    )
  const released = values.after === undefined ? null : releasedRun(store, root, values.after)
  const repairs =
    released && values.error !== undefined
      ? repairFrom({ root, store, run: released }, values.error, io)
      : null
  // A fix cannot wait for a decision, but one that asked for more work is still answered by it.
  const earlier =
    released && (!repairs || sentBack(released))
      ? earlierRun(released, skillInvoker(io.env, root))
      : null
  const origin = values.from === undefined ? null : originRun(store, root, values.from)
  // A slice inherits the problem or brief its initiative was planned from (#244, #256).
  const inherited = slice?.initiative.from ? findRun(store, root, slice.initiative.from.slug) : null
  const fromRun =
    origin ?? (inherited?.kind === 'problem' || inherited?.kind === 'question' ? inherited : null)
  const framed: FramedProblem | null =
    fromRun?.kind === 'problem' ? framedProblem(store, fromRun) : null
  const brief: BriefOrigin | null =
    fromRun?.kind === 'question' ? briefOrigin(store, fromRun) : null
  const here = listRuns(store, { repo: root })
  const lessons = followLessons(here).current
  const { kept, replaced } = keptChecks(store, root, here)
  const adopted =
    values.lesson === undefined
      ? null
      : currentLesson(withLessonFiles(root, io.env, lessons), values.lesson)
  const template = planTemplate(root, io.env, 'spec')
  // Read before anything is created, because an angle that cannot be used has to be corrected first.
  const gate = specGate(root, store, io.env)
  const picked = io.unattended
    ? null
    : pickGuide({ root, store, env: io.env }, 'plan', { given: values.guide })
  // Only the folder is reserved: the agent writes the spec in one go from the template in the
  // skill, because a client must read an existing file before replacing it, which costs a call.
  openWorkFolder(root, slug)
  noticeAccess(io, root)
  noticeBlockers(io, root, here)

  const budget = configuredBudget(root)
  const writing = writingCost(store, root, 'change')
  const run = newRunId(slug)
  registerRepo(store, root, remoteUrl(root))
  appendEvent(store, run, root, {
    type: 'plan.started',
    slug,
    idea,
    workType,
    issue,
    ...(source.tracker ? { tracker: source.tracker } : {}),
    ...(source.requeuedFrom ? { requeuedFrom: source.requeuedFrom } : {}),
    ...(source.chosen ? { chosen: source.chosen } : {}),
    ...(source.proposes ? { criteria: 'proposed' as const } : {}),
    ...(source.sliceSlug ? { sliceSlug: source.sliceSlug } : {}),
    ...(source.integrationBase ? { integrationBase: source.integrationBase } : {}),
    ...(source.maintenance ? { maintenance: source.maintenance } : {}),
    ...(source.signal ? { signal: source.signal } : {}),
    ...(earlier ? { after: earlier.after } : {}),
    ...(repairs ? { repairs: { run: repairs.run, slug: repairs.slug, error: repairs.error } } : {}),
    ...(adopted ? { lesson: adopted } : {}),
    ...(slice ? { partOf: { run: slice.initiative.id, slug: slice.initiative.slug } } : {}),
    ...(fromRun ? { from: { run: fromRun.id, slug: fromRun.slug } } : {}),
    ...(aim
      ? {
          goalOf: {
            ...{ run: aim.run, slug: aim.slug },
            ...(source.goalPolicy ? { policy: source.goalPolicy } : {}),
          },
        }
      : {}),
    budget,
    ...(gate ? { gate } : {}),
  })
  const guideFile = picked && handGuide({ root, store }, { id: run, slug }, picked)
  const guide = guideFile && guideStart(guideFile, picked, shownPath(io.cwd, guideFile))
  const templateFile = keepTemplate(store, run, dirname(file), template)
  // A run with nobody there reads it from its folder, as it reads the task of a tracker.
  if (aim) {
    writeFileSync(join(dirname(file), ATTEMPT_FILE), `${aim.lines.join('\n')}\n`)
    writeRunFile(store, run, ATTEMPT_FILE, `${aim.lines.join('\n')}\n`)
  }
  // Keep the approved slice's selected measurement names so later readings know its scope.
  if (slice?.slice.covers?.metrics.length)
    writeRunFile(store, run, 'metric-coverage', slice.slice.covers.metrics.join('\n'))
  // Copied next to the spec so the agent reads it like any file of the work, and into the store
  // so the record keeps what the plan started from.
  const read = source.tracker
    ? {
        title: source.tracker.title,
        text: `# ${source.tracker.title}\n\n${source.tracker.url ? `${source.tracker.url}\n\n` : ''}${source.tracker.body}\n`,
      }
    : issue === null
      ? null
      : readIssue(root, io.env, issue, { asksAuthor: true })
  const issueFile = read && 'text' in read ? join(dirname(file), 'issue.md') : null
  if (read && 'text' in read && issueFile) {
    writeFileSync(issueFile, read.text)
    writeRunFile(store, run, 'issue.md', read.text)
  }

  let checks: { name: string; command: string }[] = []
  let pattern = DEFAULT_BRANCH_PATTERN
  let approvals = approvalsLevel(null)
  let site: string | null = null
  let app: AppSettings | null = null
  try {
    const config = readConfig(root)
    const preferences = repositoryPreferences(root, io.env, config)
    pattern = preferences.branch?.value ?? pattern
    approvals = preferences.approvals.value
    site = siteOrigin(config?.site)
    app = appSettings(config)
    checks = detectChecks(root).checks
  } catch {
    // A broken config is reported by wl check; planning can still go ahead.
  }
  const branch = branchName(pattern, { slug, type: workType, issue })
  const guidance = guidanceFile(root, io.env)
  const rules = rulesFor(root, io.env, 'plan', `${slug} ${idea}`)
  // Planning runs no checks, but a base check already recorded for this exact tree is worth
  // knowing. The tree is only computed when the repository has a recorded base check at all.
  const baseline = latestBaseline(store, root)
    ? latestBaseline(store, root, workingTree(root))
    : null
  if (values.json) {
    printJson(io, 'wholeloop/plan-start@1', {
      host: hostFor(root, io.env).id,
      run,
      slug,
      kind: 'change',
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
    })
    return EXIT.ok
  }
  io.out(
    [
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
    ].join('\n'),
  )
  return EXIT.ok
}

/**
 * The template next to the plan, where any client may read it, and in the record, which is what a
 * check reads: an edit of the original, or of this copy, never changes what the plan answers.
 */
function keepTemplate(store: string, run: string, folder: string, text: string | null) {
  if (text === null) return null
  const file = join(folder, TEMPLATE_FILE)
  writeFileSync(file, text)
  writeRunFile(store, run, TEMPLATE_FILE, text)
  return file
}

/** Work has a folder that shows its name is taken. A scope has none, so its run is asked for. */
function requireFreeSlug(store: string, root: string, slug: string) {
  const scope = findRun(store, root, slug)
  if (scope?.scopeOf && scope.phase !== 'dropped')
    throw new CliError(
      `${slug} is a scope of ${scope.scopeOf.slug}.`,
      EXIT.refused,
      'choose another slug.',
    )
}

/** The checks earlier released work kept in its folder, with what it delivered and changed. */
function keptChecks(store: string, root: string, runs: readonly RunState[]) {
  const files = (slug: string) => {
    const dir = workFolder(root, slug)
    if (!existsSync(dir)) return []
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
  }
  const specification = (run: RunState) => readRunFile(store, run.id, planFile(run)) ?? ''
  const merges = new Map<string, string[] | null>()
  const changed = (run: RunState) => {
    const commit = run.merge?.commit
    if (!commit) return null
    if (!merges.has(commit)) merges.set(commit, changedFiles(root, commit))
    return merges.get(commit) ?? null
  }
  const { candidates, replaced } = keptCandidates(runs, files, { changed, specification })
  const kept: KeptCheck[] = candidates.map(({ run, kept }) => ({
    slug: run.slug,
    title: parseSpec(specification(run)).title || run.slug,
    changed: changed(run),
    kept,
  }))
  return { kept, replaced }
}

/**
 * The slice a plan starts (#138). The slices it needs must be merged first: a slice built on
 * unmerged work would review and release changes that are not there yet. Which ones it needs is
 * the initiative's to say (#159); by default the one before it.
 */
function sliceToStart(
  store: string,
  root: string,
  name: string,
  slug: string,
  integrationBase?: string,
  requeuedFrom?: string,
  merged: readonly string[] = [],
): { initiative: RunState; slice: Slice; position: SliceOf } {
  const initiative = findRun(store, root, name)
  if (initiative?.kind !== 'initiative')
    throw noRunNamed(name, {
      what: 'initiative *',
      next: 'check the name with wl status, or plan without --in.',
      among: listRuns(store, { repo: root }).filter((run) => run.kind === 'initiative'),
    })
  requireActiveRun(initiative)
  if (initiative.scopeOf)
    throw new CliError(
      `${name} is a scope of ${initiative.scopeOf.slug}, which its slices belong to.`,
      EXIT.refused,
      `use --in ${initiative.scopeOf.slug}.`,
    )
  if (!initiative.slices)
    throw new CliError(
      `${name} is not approved yet.`,
      EXIT.refused,
      `ask the person to approve the initiative, then run wl plan approve ${name}.`,
    )
  const runs = listRuns(store, { repo: root })
  const slices = sliceRuns(initiative, runs)
  const index = slices.findIndex((item) => item.slice.slug === slug)
  const slice = slices[index]?.slice
  if (!slice)
    throw new CliError(
      `${slug} is not a slice of ${name}. Its slices are ${slices.map((item) => item.slice.slug).join(', ')}.`,
      EXIT.refused,
      'plan one of those slices, or change the initiative and approve it again.',
    )
  const existing = slices[index]?.run
  if (existing?.scopeOf)
    throw new CliError(
      `${existing.slug} was dropped, and ${slug} with it.`,
      EXIT.refused,
      `move the slice to another scope of ${name}, then run wl plan approve ${name}.`,
    )
  if (requeuedFrom && existing && existing.id !== requeuedFrom)
    ask(
      `Slice ${slug} already belongs to ${existing.slug}. Review the initiative and tracker item.`,
    )
  // Only the slices this one needs: absent "after", the one before it, as slices first were (#159).
  const [waiting] = waitingFor(initiative, slices, index, (run) =>
    Boolean(
      run.merge ||
        merged.includes(run.id) ||
        (integrationBase && run.integrated?.branch === integrationBase),
    ),
  )
  if (waiting)
    throw new CliError(
      `${waiting.slice.slug} is not merged yet, and ${slug} comes after it.`,
      EXIT.refused,
      waiting.run?.phase === 'dropped'
        ? `change the dependency on the dropped slice, then run wl plan approve ${name}.`
        : waiting.run
          ? `finish ${waiting.slice.slug} first; wl next shows its next step.`
          : sliceCommand(name, waiting.slice),
    )
  return {
    initiative,
    slice,
    position: {
      initiative: name,
      ...(slice.scope ? { scope: slice.scope } : {}),
      position: index + 1,
      of: slices.length,
      delivers: slice.delivers,
    },
  }
}

/** Use the approved snapshot. Edits to the working file are still waiting for a decision. */
function approvedSlicePrd(store: string, initiative: RunState, slice: Slice) {
  const text = readRunFile(store, initiative.id, 'initiative.md')
  const spec = text === null ? null : parseSpec(text)
  if (!readRunFile(store, initiative.id, PRD_DRAFT_HASH) && !(spec && hasPrd(spec))) return null
  if (!spec || bodyHash(spec) !== initiative.specHash)
    throw new CliError(
      `The approved PRD for ${initiative.slug} could not be read.`,
      EXIT.refused,
      `restore and approve the PRD with wl plan approve ${initiative.slug}, then start the slice.`,
    )
  return slicePrd(spec, slice)
}

/** The run --from names: a finished brief, or a problem decided go (#244, #256). */
function originRun(store: string, root: string, name: string): RunState {
  return findRun(store, root, name)?.kind === 'question'
    ? finishedBrief(store, root, name)
    : goProblem(store, root, name)
}

/** What plan-start JSON says about the origin; the kind was added with briefs (#256). */
function fromPayload(framed: FramedProblem | null, brief: BriefOrigin | null) {
  if (framed) return { from: { kind: 'problem' as const, ...framed } }
  return brief ? { from: { kind: 'brief' as const, ...brief } } : {}
}

/** wl plan start <slug> --type initiative: an initiative's plan, with no branch and no checks. */
function startInitiative(
  values: {
    issue?: string
    after?: string
    lesson?: string
    in?: string
    from?: string
    prd?: string
    json?: boolean
  },
  positionals: string[],
  io: Io,
): number {
  const [slug = '', ...words] = positionals
  const goal = words.join(' ').trim()
  const badSlug = slugProblem(slug)
  if (badSlug) throw usageError(badSlug, START_USAGE)
  if (!goal && values.prd === undefined)
    throw usageError(
      'Describe the goal in quotes after the slug, or import with --prd.',
      START_USAGE,
    )
  if (values.lesson !== undefined || values.after !== undefined || values.in !== undefined)
    throw usageError(
      'An initiative is planned on its own: drop --lesson, --after and --in.',
      START_USAGE,
    )
  const issue = values.issue === undefined ? null : parseIssue(values.issue)
  if (values.issue !== undefined && issue === null)
    throw usageError('The issue must be a positive number, such as --issue 42.', START_USAGE)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  requireFreeSlug(store, root, slug)
  const origin = values.from === undefined ? null : originRun(store, root, values.from)
  const framed = origin?.kind === 'problem' ? framedProblem(store, origin) : null
  const brief = origin?.kind === 'question' ? briefOrigin(store, origin) : null
  const file = initiativePath(root, slug)
  const folder = shownPath(io.cwd, dirname(file))
  if (existsSync(dirname(file)))
    throw new CliError(
      `Work named ${slug} already exists at ${folder}.`,
      EXIT.refused,
      `choose another slug, or ask the person whether ${folder} can be removed because its work is finished.`,
    )
  let imported: string | null = null
  if (values.prd !== undefined) {
    try {
      imported = readFileSync(resolve(io.cwd, values.prd), 'utf8')
    } catch {
      throw new CliError(
        `Could not read the PRD at ${values.prd}.`,
        EXIT.refused,
        'give --prd a readable Markdown file and run the command again.',
      )
    }
  }
  const template = planTemplate(root, io.env, 'prd')
  const draft = prdDraft(slug, goal, imported, framed, brief, template)
  const spec = parseSpec(draft.text)
  openWorkFolder(root, slug)
  noticeAccess(io, root)
  writeFileSync(file, draft.text)
  const budget = configuredBudget(root, true)
  const writing = writingCost(store, root, 'initiative')
  const run = newRunId(slug)
  registerRepo(store, root, remoteUrl(root))
  appendEvent(store, run, root, {
    type: 'plan.started',
    slug,
    idea: spec.sections.get('Goal') ?? goal,
    issue,
    kind: 'initiative',
    ...(origin ? { from: { run: origin.id, slug: origin.slug } } : {}),
    budget,
  })
  const templateFile = keepTemplate(store, run, dirname(file), template)
  // An import with every heading is already a document the person can review in plan check.
  writeRunFile(
    store,
    run,
    PRD_DRAFT_HASH,
    draft.missing?.length === 0 ? 'imported' : bodyHash(spec),
  )
  let approvals = approvalsLevel(null)
  let site: string | null = null
  try {
    const config = readConfig(root)
    approvals = repositoryPreferences(root, io.env, config).approvals.value
    site = siteOrigin(config?.site)
  } catch {
    // A broken config is reported by wl check; planning can still go ahead.
  }
  const guidance = guidanceFile(root, io.env)
  const rules = rulesFor(root, io.env, 'plan', spec.body)
  const handoffs = repositoryHandoffs(
    { root, store, run: { id: run, slug } },
    ['prd.import', 'prd.publish'],
    io.env,
  )
  if (values.json) {
    printJson(io, 'wholeloop/plan-start@1', {
      host: hostFor(root, io.env).id,
      run,
      slug,
      kind: 'initiative',
      issue,
      initiative: file,
      ...(templateFile ? { template: templateFile } : {}),
      guidance,
      ...rulesPayload(rules),
      ...(handoffs.length ? { handoffs } : {}),
      ...(site ? { site } : {}),
      approvals,
      budget,
      writingMedian: writing,
      ...(draft.missing ? { missing: draft.missing } : {}),
      ...fromPayload(framed, brief),
    })
    return EXIT.ok
  }
  io.out(
    [
      `Initiative: ${shownPath(io.cwd, file)}`,
      ...(templateFile ? [`Template: ${shownPath(io.cwd, templateFile)}`] : []),
      ...(draft.missing?.length ? [`PRD sections to complete: ${draft.missing.join(', ')}`] : []),
      ...(site ? [`Site: ${site}`] : []),
      ...rulesLines(rules),
      ...handoffs.flatMap(handoffLines),
      ...(framed ? framedLines(framed, 'initiative') : []),
      ...(brief ? briefLines(brief, 'initiative') : []),
      `Approvals: ${approvals}`,
      budgetLine(budget, slug),
      ...(writing ? [writingLine(writing, 'initiative')] : []),
      `Next: complete the PRD at that path as the initiative guide says, ${approvals === 'none' ? `then run wl plan approve ${slug} yourself` : `ask the person to approve it, then run wl plan approve ${slug}`}`,
    ].join('\n'),
  )
  return EXIT.ok
}

const budgetLine = (budget: number, slug: string) =>
  `Budget: ${count(budget)} output tokens; check with wl plan check ${slug}`

/** What writing the file has cost in this repository's earlier plans of the same kind (#283). */
const writingCost = (store: string, root: string, kind: 'change' | 'initiative') =>
  writingMedian(listRuns(store, { repo: root }).filter((run) => run.kind === kind))

/**
 * The lesson a plan adopts (#117). Only a lesson wl reports now can be adopted, so the record holds
 * the evidence the person saw, never a pattern that stopped recurring or was mistyped.
 */
function currentLesson(lessons: readonly Lesson[], id: string): AdoptedLesson {
  const lesson = lessons.find((candidate) => candidate.id === id)
  if (!lesson)
    throw new CliError(
      `${id} is not a current lesson for this repository.`,
      EXIT.refused,
      'run wl lessons to see the current ones and their ids, or plan without --lesson.',
    )
  return {
    id: lesson.id,
    finding: lesson.finding,
    runs: lesson.runs,
    ...(lesson.file ? { file: lesson.file } : {}),
  }
}

function releasedRun(store: string, root: string, slug: string): RunState {
  const run = findRun(store, root, slug)
  if (run) return run
  throw noRunNamed(slug, {
    what: 'run * to continue',
    next: 'check the slug with wl status, or plan without --after.',
    among: listRuns(store, { repo: root }).filter((run) => run.kind === 'change'),
  })
}

const sentBack = ({ learned }: RunState) =>
  learned?.decision === 'iterate' || learned?.decision === 'remove' ? learned.decision : null

/**
 * The released run a plan continues (#97). Only a change the person sent back can be continued:
 * linking to one they kept would claim a reason the record does not hold.
 */
function earlierRun(
  earlier: RunState,
  invoke: SkillInvoker,
): { after: AfterRun; note: string | null; impact?: ImpactRow[] } {
  const { slug } = earlier
  const decision = sentBack(earlier)
  if (!decision)
    throw new CliError(
      earlier.learned?.decision
        ? `${slug} was kept, so there is nothing to iterate on or remove.`
        : `${slug} has no decision recorded after release.`,
      EXIT.refused,
      earlier.learned?.decision
        ? 'plan the idea as new work, without --after.'
        : `run ${invoke('wl-learn', slug).command} first, or plan without --after.`,
    )
  return {
    after: { run: earlier.id, slug, decision },
    note: earlier.learned?.note ?? null,
    impact: earlier.checkpoints?.history.at(-1)?.impact ?? earlier.impact,
  }
}

function describeAfter(after: AfterRun, note: string | null): string {
  const verb = after.decision === 'iterate' ? 'Iterates on' : 'Removes'
  return `${verb}: ${after.slug}, sent back with ${after.decision}${note ? `: ${note}` : ''}`
}
