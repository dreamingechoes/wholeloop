// Opens the plan of a change: its folder, its record, and what its writer reads before the first line.
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setupPrompt } from '../agent/skill.js'
import { workingTree } from '../build/tree.js'
import { type AppSettings, approvalsLevel, appSettings } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { detectChecks } from '../check/detect.js'
import { siteOrigin } from '../check/settings/work.js'
import { ATTEMPT_FILE } from '../goal/brief.js'
import { guideStart, handGuide } from '../guides/give.js'
import { noticeAccess } from '../install/access.js'
import { englishList } from '../install/client.js'
import { HEADLESS } from '../policy/policy.js'
import { guidanceFile, repositoryPreferences, rulesFor } from '../rules/inventory.js'
import { blockers } from '../setup/look.js'
import { remoteUrl } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import type { RunState } from '../state/run-state.js'
import { latestBaseline } from '../state/runs.js'
import { appendEvent, newRunId, registerRepo, writeRunFile } from '../state/store.js'
import { openWorkFolder, shownPath } from '../workspace/paths.js'
import { configuredBudget } from './budget.js'
import { readIssue } from './issue.js'
import { branchName, DEFAULT_BRANCH_PATTERN } from './naming.js'
import type { Origins, Source } from './origins.js'
import { keepTemplate, writingCost } from './start-shared.js'

interface Named {
  root: string
  store: string
  slug: string
  idea: string
}

/** Gives the plan its folder and its record, and hands over what its writer reads. */
export function openPlan(
  { root, store, slug, idea, source }: Named & { source: Source },
  from: Origins,
  io: Io,
) {
  const { aim, slice, workType, issue, file, repairs, earlier } = from
  const { fromRun, adopted, template, gate, picked, here } = from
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
    flow: from.flow,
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
  return { run, budget, writing, guide, templateFile, read, issueFile }
}

/** What the repository says about the work: its checks, its rules and what it asks of a change. */
export function surroundings(
  { root, store, slug, idea }: Named,
  { workType, issue }: Origins,
  env: NodeJS.ProcessEnv,
) {
  let checks: { name: string; command: string }[] = []
  let pattern = DEFAULT_BRANCH_PATTERN
  let approvals = approvalsLevel(null)
  let site: string | null = null
  let app: AppSettings | null = null
  try {
    const config = readConfig(root)
    const preferences = repositoryPreferences(root, env, config)
    pattern = preferences.branch?.value ?? pattern
    approvals = preferences.approvals.value
    site = siteOrigin(config?.site)
    app = appSettings(config)
    checks = detectChecks(root).checks
  } catch {
    // A broken config is reported by wl check; planning can still go ahead.
  }
  const branch = branchName(pattern, { slug, type: workType, issue })
  const guidance = guidanceFile(root, env)
  const rules = rulesFor(root, env, 'plan', `${slug} ${idea}`)
  // Planning runs no checks, but a base check already recorded for this exact tree is worth
  // knowing. The tree is only computed when the repository has a recorded base check at all.
  const baseline = latestBaseline(store, root)
    ? latestBaseline(store, root, workingTree(root))
    : null
  return { checks, approvals, site, app, branch, guidance, rules, baseline }
}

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
