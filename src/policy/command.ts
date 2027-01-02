// A grant comes from the person and is stored separately from any branch it authorizes.
import { loadRun } from '../build/context.js'
import { workingTree } from '../build/tree.js'
import { POLICY_POINTS } from '../contracts/policy.js'
import { confirmed, inOwnTerminal } from '../person/place.js'
import { REHEARSE, rehearse } from '../rehearse/command.js'
import { differenceLines, seenLines } from '../seen/words.js'
import { parse } from '../shared/args.js'
import type { Command } from '../shared/command.js'
import { EXIT, usageError } from '../shared/errors.js'
import { printJson } from '../shared/output.js'
import { requireRoot } from '../shared/root.js'
import { storeRoot } from '../state/location.js'
import { checkedTree } from '../state/run-state.js'
import { listRuns } from '../state/runs.js'
import { appendEvent, readRun, writeRepositoryState } from '../state/store.js'
import { decisionLine, personDecides } from './decision.js'
import { givenLines, grant, show } from './give.js'
import { GRANT, positiveNumber } from './grant.js'
import { laterLine } from './later.js'
import { ask, DAY, type Policy, policySummary, storedPolicy } from './policy.js'

const REVIEW = 'wl policy review <slug> [--finding "<open finding>"] [--json]'

const SHOW = 'wl policy show [--json]'

const REVOKE = 'wl policy revoke [--json]'

const EXTEND = 'wl policy extend [--expires <days>] [--json]'

const REPORT = 'wl policy report [--since <date>] [--json]'

const OVERRIDE = 'wl policy override <slug> <point> --note "<why>" [--json]'

const text = { type: 'string' } as const

const bool = { type: 'boolean' } as const

export const policyCommand: Command = {
  summary: 'Grant, inspect or revoke a repository policy',
  forms: [
    {
      usage: GRANT,
      schemas: ['policy@1'],
      does: 'Say what wl may decide without you, until when and within which limits.',
      example: 'wl policy grant --until draft --points spec,result --review angles',
    },
    {
      usage: REHEARSE,
      schemas: ['policy-rehearsal@1'],
      does: 'Try a grant in an invented project before you give it.',
    },
    {
      usage: SHOW,
      schemas: ['policy@1'],
      does: 'Show the policy of this repository and what is left of its limits.',
      example: 'wl policy show',
    },
    {
      usage: REVOKE,
      schemas: ['policy@1'],
      does: 'Take the policy away now. Work that is open waits for you.',
      example: 'wl policy revoke',
    },
    {
      usage: EXTEND,
      schemas: ['policy@1'],
      does: 'Give the active policy more time. Its limits stay as they are.',
      options: { expires: 'How many days from now, 30 at most. Without it, 7.' },
      example: 'wl policy extend --expires 14',
    },
    {
      usage: REPORT,
      schemas: ['policy-report@1'],
      does: 'List what the policy decided, with the evidence of each decision.',
      example: 'wl policy report',
    },
    {
      usage: REVIEW,
      schemas: ['policy-review@1'],
      does: 'Record that you reviewed the exact files of a build or of a pull request.',
    },
    {
      usage: OVERRIDE,
      schemas: ['policy@1'],
      does: 'Replace a decision of the policy with yours.',
    },
  ],
  options: {
    preset: 'The limits to start from: overnight, for a few hours, or week. Without it, week.',
    until:
      'Where the work ends. Without it, draft: a draft pull request that waits for you. After ready, it is experimental.',
    integration: 'The branch that gets the work, with --until integrated. Never the default one.',
    points: 'What it decides: spec, result, ready, integrate, merge, release, expose, learn.',
    kinds: 'The kinds of change that it takes, separated by commas. Without it, fix.',
    paths: 'The only paths that a change can touch. Without it, all of them.',
    forbid: 'The paths that a change can never touch.',
    attempts: 'How many attempts at the checks each build has.',
    'max-diff': 'The most lines that a change can add and delete.',
    runs: 'How many pieces of work it can start in a day.',
    tokens:
      'The output tokens after which no other turn starts, for one piece of work and for a day, as in 24000,64000.',
    hours: 'The most hours for one piece of work, and for a day, as in 1,4.',
    expires: 'How many days it lasts, 30 at most. Without it, 7.',
    review: 'Who reviews: person, or angles, which are other models with a minimum.',
    'check-changes': 'Also go on when a change touches its own checks, if the review passes it.',
    questions:
      'Who answers the questions of a plan: person, or model, which writes its choice down.',
    criteria:
      'For a task without criteria: ask the person, or take the proposed ones if a review passes them.',
    comment: 'Leave one comment in the task when it stops.',
    move: 'Move the card of the task on your board.',
    maintain: 'The routines that can start work, each with its number for seven days.',
    signals:
      'The sources whose signals can start a correction, each with its number for seven days.',
    goals: 'The goals to work at, each with its number of attempts for seven days.',
    merges: 'How many changes it can merge in a day. Without it, the same as --runs.',
    revert: 'Merge the change that undoes a merge which broke the default branch.',
    expose: 'How far it can take each flag, as in new-search=100.',
    'follow-ups': 'Make a task of a decision to iterate or to remove.',
    iterations: 'How many times in a row it can decide to iterate. Without it, 2.',
    isolated: 'Run each turn behind walls that wl tries. It is so without it too.',
    'without-walls':
      'Let its turns work on this computer as you, with everything that you can read.',
    reserved: 'Do not start a build without checks that the builder never sees.',
    preview: 'Show the whole grant and give nothing.',
    read: 'Also run once your own commands that only read. Without it, wl asks.',
    since: 'From this day, as in 2027-01-31. Without it, everything.',
    finding: 'A problem that you found. The change goes back to its builder.',
    '<options of grant>': 'Any option of wl policy grant, written the same.',
    '<point>': 'The decision that you replace: spec, result, ready or integrate.',
    note: 'Why.',
  },
  negative: 'A situation of the trial did not go as it should.',
  async run(args, io) {
    const [sub, ...rest] = args
    const root = requireRoot(io.cwd)
    const store = storeRoot(io.env)
    if (sub === 'grant') return grant(rest, io, root, store)
    if (sub === 'rehearse') return rehearse(rest, io, root, store)
    if (sub === 'show') return show(io, root, store, parse(rest, { json: bool }, SHOW).values.json)
    if (sub === 'report') {
      const { values } = parse(rest, { json: bool, since: text }, REPORT)
      const since = values.since ? Date.parse(values.since) : 0
      if (!Number.isFinite(since)) throw usageError('Use an ISO date for --since.', REPORT)
      const summary = policySummary(store, root)
      const runs = listRuns(store, { repo: root })
      const decisions = runs
        .flatMap(({ slug, policyDecisions }) =>
          (policyDecisions ?? [])
            .filter(({ at }) => Date.parse(at) >= since)
            .map((item) => ({ slug, ...item })),
        )
        .sort((a, b) => a.at.localeCompare(b.at))
      const later = runs
        .flatMap(({ slug, laterDecisions }) =>
          (laterDecisions ?? [])
            .filter(({ at }) => Date.parse(at) >= since)
            .map((item) => ({ slug, ...item })),
        )
        .sort((a, b) => a.at.localeCompare(b.at))
      // What a person did by themselves is not something that a policy answers for.
      const changed = runs.flatMap(({ slug, seen = [], policyDecisions, laterDecisions }) => {
        const own = policyDecisions || laterDecisions
        const recent = seen.filter(({ at }) => Date.parse(at) >= since)
        return own && recent.length ? [{ slug, seen: recent }] : []
      })
      const seen = changed.flatMap(({ slug, seen }) => seen.map((one) => ({ slug, seen: one })))
      if (values.json)
        printJson(io, 'wholeloop/policy-report@1', {
          ...{ ...summary, decisions },
          ...(later.length ? { later } : {}),
          ...(seen.length ? { seen } : {}),
        })
      else
        io.out(
          [
            ...differenceLines(changed),
            ...decisions.map(
              (record) =>
                `${record.slug}: ${decisionLine(record)}${record.replaced ? ` Replaced by the person: ${record.replaced}` : ''}`,
            ),
            ...later.map(
              (record) =>
                `${record.slug}: ${laterLine(record)}${record.replaced ? ` Replaced by the person: ${record.replaced}` : ''}`,
            ),
            ...changed.flatMap(({ slug, seen }) =>
              seenLines(seen).map((line) => `${slug}: ${line}`),
            ),
            ...(!decisions.length && !later.length ? ['No decisions recorded by a policy.'] : []),
            ...(summary.warning ? [summary.warning] : []),
          ].join('\n'),
        )
      return EXIT.ok
    }
    if (sub === 'extend' || sub === 'revoke') {
      const { values } = parse(
        rest,
        { json: bool, ...(sub === 'extend' ? { expires: text } : {}) },
        `wl policy ${sub}`,
      )
      const prior = storedPolicy(store, root) ?? ask('There is no policy for this repository.')
      const now = new Date()
      const next: Policy = { ...prior, changedAt: now.toISOString() }
      // Taking it away only makes it safer, so nobody has to show that they are the person.
      if (sub === 'revoke') next.revoked = true
      else {
        personDecides(root, io, Date.parse(prior.changedAt), 'the policy ends when it did')
        if (prior.revoked) return ask('A revoked policy needs a new grant.')
        const days = typeof values.expires === 'string' ? values.expires : '7'
        next.expiresAt = new Date(
          now.getTime() + positiveNumber(days, 'expires', 30) * DAY,
        ).toISOString()
        if (inOwnTerminal(io))
          (values.json ? io.err : io.out)(givenLines(next, io, root, store).join('\n'))
        await confirmed(io, 'Extend it?', 'The policy was not extended')
      }
      writeRepositoryState(store, 'policy', root, next)
      return show(io, root, store, values.json)
    }
    if (sub === 'review' || sub === 'override') {
      // Each form refuses the option of the other one, which it would not use.
      const asked: {
        values: { json?: boolean; finding?: string; note?: string }
        positionals: string[]
      } =
        sub === 'review'
          ? parse(rest, { json: bool, finding: text }, REVIEW, true)
          : parse(rest, { json: bool, note: text }, OVERRIDE, true)
      const {
        values,
        positionals: [slug, point, ...extra],
      } = asked
      if (!slug || extra.length || (sub === 'review' && point))
        throw usageError('Name one build.', sub === 'review' ? REVIEW : OVERRIDE)
      const { run, work } = loadRun(io, slug, sub === 'review' ? REVIEW : OVERRIDE)
      const events = readRun(store, run.id)
      if (sub === 'override') {
        const selected = POLICY_POINTS.find((item) => item === point)
        const prior = run.policyDecisions
          ?.filter((item) => item.point === selected && !item.replaced)
          .at(-1)
        if (!selected || !prior || !values.note?.trim())
          return ask('Name a recorded policy decision and the person’s reason to replace it.')
        personDecides(root, io, Date.parse(prior.at))
        appendEvent(store, run.id, root, {
          type: 'policy.overridden',
          point: selected,
          note: values.note.trim(),
        })
        return show(io, root, store, values.json)
      }
      const heard = personDecides(root, io, Date.parse(events.at(-1)?.at ?? '') || 0)
      const tree = workingTree(work)
      if (!run.lastCheck?.passed || !checkedTree(run.lastCheck, tree))
        return ask('Run the checks on this tree before recording its review.')
      const review = {
        tree,
        findings: values.finding?.trim() ? [values.finding.trim()] : [],
        heard,
      }
      appendEvent(store, run.id, root, { type: 'policy.reviewed', review })
      if (values.json) printJson(io, 'wholeloop/policy-review@1', { slug, run: run.id, review })
      else
        io.out(
          `Review for ${tree}: ${review.findings.length ? 'open finding recorded' : 'no open finding recorded'}.`,
        )
      return EXIT.ok
    }
    throw usageError(
      'Choose grant, rehearse, show, extend, revoke, review, override or report.',
      GRANT,
    )
  },
}
