// wl plan start <slug> --type initiative: an initiative's plan, with no branch and no checks.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { approvalsLevel } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { siteOrigin } from '../check/settings/work.js'
import { briefLines, briefOrigin } from '../discover/from-brief.js'
import { framedLines, framedProblem } from '../frame/plan-from.js'
import { hostFor } from '../hosts/index.js'
import { noticeAccess } from '../install/access.js'
import { handoffLines, repositoryHandoffs } from '../integrations/repository-skill.js'
import {
  guidanceFile,
  repositoryPreferences,
  rulesFor,
  rulesLines,
  rulesPayload,
} from '../rules/inventory.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { remoteUrl } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { parseIssue } from '../shared/issue-number.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import { appendEvent, newRunId, registerRepo, writeRunFile } from '../state/store.js'
import { planTemplate } from '../templates/choice.js'
import { initiativePath, openWorkFolder, shownPath } from '../workspace/paths.js'
import { configuredBudget, writingLine } from './budget.js'
import { slugProblem } from './naming.js'
import { PRD_DRAFT_HASH, prdDraft } from './prd.js'
import { bodyHash, parseSpec } from './spec.js'
import { START_USAGE } from './start-args.js'
import {
  budgetLine,
  fromPayload,
  keepTemplate,
  originRun,
  requireFreeSlug,
  writingCost,
} from './start-shared.js'

/** Start the plan of an initiative. It has no branch, because each of its slices has its own. */
export function startInitiative(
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
