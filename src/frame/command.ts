// wl frame start | decide: frame a problem before any plan, and record the person's decision to go
// ahead, hold or drop it (#242). The frame is a run of its own, so a problem on hold waits in
// wl status without a spec nobody builds.

import { existsSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { askAgainst, recordCase, SAID_OPTIONS, saysCase, showCase } from '../against/ask.js'
import { frameEvidence } from '../against/evidence.js'
import { caseFirst, caseRead } from '../against/next.js'
import { skillInvoker } from '../agent/skill.js'
import { chainOn } from '../check/chosen.js'
import { readConfig } from '../check/config.js'
import { siteOrigin } from '../check/settings/work.js'
import { briefLines, briefOrigin, finishedBrief } from '../discover/from-brief.js'
import { guideStart, handGuide, pickGuide } from '../guides/give.js'
import { noticeAccess } from '../install/access.js'
import { requireReply, UNHEARD_LINE } from '../person/heard.js'
import { slugProblem } from '../plan/naming.js'
import { guidanceFile } from '../rules/inventory.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { CliError, EXIT, usageError } from '../shared/errors.js'
import { remoteUrl } from '../shared/git.js'
import type { Io } from '../shared/io.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import type { FrameDecision } from '../state/events.js'
import { storeRoot } from '../state/location.js'
import { listRuns, noRunNamed, soundRun } from '../state/runs.js'
import { appendEvent, newRunId, readRun, registerRepo, writeRunFile } from '../state/store.js'
import { openWorkFolder, problemPath, shownPath } from '../workspace/paths.js'
import { PROBLEM_SECTIONS, parseProblem, problemProblems } from './problem.js'

const START_USAGE = 'wl frame start <slug> [--from <brief>] [--guide <name>] "<problem>" [--json]'
const DECIDE_USAGE = 'wl frame decide <slug> go|hold|drop --note "<why>" [--json]'
const AGAINST_USAGE = 'wl frame decide <slug> --against go|hold|drop [--json]'
const DECISIONS: readonly FrameDecision[] = ['go', 'hold', 'drop']

function start(args: string[], io: Io): number {
  const { values, positionals } = parse(
    args,
    { from: { type: 'string' }, guide: { type: 'string' }, json: { type: 'boolean' } },
    START_USAGE,
    true,
  )
  const [slug = '', ...words] = positionals
  const problem = words.join(' ').trim()
  const badSlug = slugProblem(slug)
  if (badSlug) throw usageError(badSlug, START_USAGE)
  if (!problem) throw usageError('Describe the problem in quotes after the slug.', START_USAGE)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const file = problemPath(root, slug)
  const folder = shownPath(io.cwd, dirname(file))
  // Same rule as a plan: a silent suffix would hide the clash, so an existing name is the person's.
  if (existsSync(dirname(file)))
    throw new CliError(
      `Work named ${slug} already exists at ${folder}.`,
      EXIT.refused,
      `choose another slug, or ask the person whether ${folder} can be removed because its work is finished.`,
    )
  // A frame starts from a brief only: a problem framed from another problem is the same one (#256).
  const origin = values.from === undefined ? null : finishedBrief(store, root, values.from)
  const brief = origin ? briefOrigin(store, origin) : null
  // Read before anything is created, because a guide that cannot be used has to be corrected first.
  const picked = pickGuide({ root, store, env: io.env }, 'frame', { given: values.guide })
  openWorkFolder(root, slug)
  noticeAccess(io, root)
  const run = newRunId(slug)
  registerRepo(store, root, remoteUrl(root))
  appendEvent(store, run, root, {
    type: 'frame.started',
    slug,
    problem,
    ...(origin ? { from: { run: origin.id, slug: origin.slug } } : {}),
  })
  const guideFile = handGuide({ root, store }, { id: run, slug }, picked)
  const guide = guideStart(guideFile, picked, shownPath(io.cwd, guideFile))
  const guidance = guidanceFile(root, io.env)
  let site: string | null = null
  try {
    site = siteOrigin(readConfig(root)?.site)
  } catch {
    // A broken config is reported by wl check. The frame can start without the site.
  }
  if (values.json) {
    printJson(io, 'wholeloop/frame-start@1', {
      run,
      slug,
      problem: file,
      sections: PROBLEM_SECTIONS,
      guide: guide.payload,
      guidance,
      ...(site ? { site } : {}),
      ...(brief ? { from: { kind: 'brief', ...brief } } : {}),
    })
    return EXIT.ok
  }
  io.out(
    [
      `Problem: ${shownPath(io.cwd, file)}`,
      `Sections: ${PROBLEM_SECTIONS.join(', ')}`,
      guide.line,
      ...(site ? [`Site: ${site}`] : []),
      ...(guidance ? [`Guidance: ${guidance}`] : []),
      ...(brief ? briefLines(brief, 'frame') : []),
      `Next: write the problem at that path as the framing guide says, ${caseFirst(root, store, { slug }, DECISIONS)}ask the person to decide, then run wl frame decide ${slug} go|hold|drop --note "<why>"`,
    ].join('\n'),
  )
  return EXIT.ok
}

async function decide(args: string[], io: Io): Promise<number> {
  const { values, positionals } = parse(
    args,
    {
      note: { type: 'string' },
      against: { type: 'string' },
      ...SAID_OPTIONS,
      json: { type: 'boolean' },
    },
    DECIDE_USAGE,
    true,
  )
  const { against } = values
  if (saysCase(values)) {
    if (positionals.length > 1 || values.note !== undefined || against !== undefined)
      throw usageError('Record a point of a case on its own.', AGAINST_USAGE)
    return recordCase(positionals[0], values, io)
  }
  if (against !== undefined && (positionals.length > 1 || values.note !== undefined))
    throw usageError('Ask for a case before the decision, and not with it.', AGAINST_USAGE)
  const [slug, given, ...rest] = positionals
  const decision = against ?? given
  if (!slug || rest.length) throw usageError('Name one problem and one decision.', DECIDE_USAGE)
  if (!DECISIONS.includes(decision as FrameDecision))
    throw usageError(`The decision must be one of ${DECISIONS.join(', ')}.`, DECIDE_USAGE)
  const note = values.note?.trim()
  // The reason is what a later reader needs most, above all for a hold or a drop.
  if (!note && against === undefined) throw usageError('Say why with --note "<why>".', DECIDE_USAGE)
  const root = requireRoot(io.cwd)
  const store = storeRoot(io.env)
  const run = soundRun(store, root, slug)
  if (run?.kind !== 'problem')
    throw noRunNamed(slug, {
      what: 'framed problem *',
      next: `wl frame start ${slug} "<problem>"`,
      among: listRuns(store, { repo: root }).filter((run) => run.kind === 'problem'),
    })
  if (run.phase === 'dropped')
    throw new CliError(
      `${slug} was dropped.`,
      EXIT.refused,
      `frame it again under a new slug with wl frame start <slug> "<problem>".`,
    )
  const file = problemPath(root, slug)
  if (!existsSync(file))
    throw new CliError(
      `The problem at ${file} is not written yet.`,
      EXIT.refused,
      `write it there, then run wl frame decide ${slug} ${decision} --note "<why>".`,
    )
  const text = readFileSync(file, 'utf8')
  const problems = problemProblems(parseProblem(text))
  if (problems.length)
    throw new CliError(
      `The problem cannot be decided yet:\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
      EXIT.refused,
      `fix each item in the problem, show the person what changed, then run wl frame decide ${slug} ${decision} --note "<why>".`,
    )
  const chosen = decision as FrameDecision
  if (against !== undefined) {
    const context = { root, store, run, work: root }
    return showCase(
      slug,
      await askAgainst(context, chosen, frameEvidence(text), io),
      Boolean(values.json),
      io,
    )
  }
  if (!note) throw usageError('Say why with --note "<why>".', DECIDE_USAGE)
  const { heard, reply } = requireReply(readRun(store, run.id), root, io)
  const replaces = run.frame ? { decision: run.frame.decision, note: run.frame.note } : null
  appendEvent(store, run.id, root, {
    type: 'frame.decided',
    decision: chosen,
    note,
    heard,
    ...caseRead(run),
    ...(reply ? { replyAt: reply.at } : {}),
  })
  // The store keeps the frame the decision was taken on, as it keeps an approved spec.
  writeRunFile(store, run.id, 'problem.md', text)
  const plan = skillInvoker(io.env, root)('wl-plan', `--from ${slug} <idea>`)
  // The person has decided to go ahead, so with chain on the plan follows in the same turn, up to
  // its own decision point, the approval (#292).
  const chain = chainOn(root)
  const next =
    chosen === 'go'
      ? chain
        ? `Next: plan it now with ${plan.command}, in this turn, up to its approval.`
        : `Next: plan it with ${plan.command}, now or later. If others solve it, wl done ${slug} ends it here.`
      : chosen === 'hold'
        ? `Next: nothing until the person comes back to it; wl frame decide ${slug} go|drop --note "<why>" then.`
        : null
  if (values.json) {
    printJson(io, 'wholeloop/frame-decide@1', {
      run: run.id,
      slug,
      decision: chosen,
      note,
      heard,
      chain: chosen === 'go' && chain,
      ...(replaces ? { replaces } : {}),
      ...(chosen === 'go' ? { skill: plan.skill, args: plan.args, command: plan.command } : {}),
    })
    return EXIT.ok
  }
  const verb = { go: 'Go ahead with', hold: 'Put on hold', drop: 'Dropped' }[chosen]
  io.out(
    [
      `${verb} ${slug}: ${note}`,
      ...(replaces ? [`Replaces ${replaces.decision}: ${replaces.note}`] : []),
      ...(heard === 'unknown' ? [UNHEARD_LINE] : []),
      ...(next ? [next] : []),
    ].join('\n'),
  )
  return EXIT.ok
}

export const frameCommand: Command = {
  summary: 'Frame a problem, and record whether to go ahead, hold or drop it',
  forms: [
    {
      usage: START_USAGE,
      schemas: ['frame-start@1'],
      does: 'Open the document that says what is wrong, before anybody plans a solution.',
      example: 'wl frame start unreadable-dates "People do not understand our dates"',
    },
    {
      usage: DECIDE_USAGE,
      schemas: ['frame-decide@1'],
      does: 'Record your decision about the problem. The document has to be complete.',
      example: 'wl frame decide unreadable-dates go --note "Support answers this every week"',
    },
    {
      name: 'decide --against',
      usage: AGAINST_USAGE,
      schemas: ['case-against@1'],
      does: 'Hear the case against a decision before you take it.',
    },
  ],
  options: {
    from: 'The brief of a research that this problem comes from.',
    guide: 'The guide that the model reads for this step. Without it, the one of its settings.',
    note: 'Why you decide so. It stays with the decision.',
    against: 'The decision that you are about to take: go, hold or drop.',
  },
  negative: 'Nobody could write the case.',
  async run(args, io) {
    const [sub, ...rest] = args
    if (sub === 'start') return start(rest, io)
    if (sub === 'decide') return decide(rest, io)
    throw usageError('Choose start or decide.', `${START_USAGE} | ${DECIDE_USAGE}`)
  },
}
