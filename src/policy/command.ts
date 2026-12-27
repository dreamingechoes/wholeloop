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

const OVERRIDE = 'wl policy override <slug> <point> --note "<why>" [--json]'

const text = { type: 'string' } as const

const bool = { type: 'boolean' } as const

export const policyCommand: Command = {
  summary: 'Grant, inspect or revoke a repository policy',
  usage: [
    GRANT,
    REHEARSE,
    'wl policy show|revoke [--json]',
    'wl policy extend [--expires <days>] [--json]',
    'wl policy report [--since <date>] [--json]',
    REVIEW,
    OVERRIDE,
  ],
  async run(args, io) {
    const [sub, ...rest] = args
    const root = requireRoot(io.cwd)
    const store = storeRoot(io.env)
    if (sub === 'grant') return grant(rest, io, root, store)
    if (sub === 'rehearse') return rehearse(rest, io, root, store)
    if (sub === 'show')
      return show(io, root, store, parse(rest, { json: bool }, 'wl policy show').values.json)
    if (sub === 'report') {
      const { values } = parse(
        rest,
        { json: bool, since: text },
        'wl policy report [--since <date>]',
      )
      const since = values.since ? Date.parse(values.since) : 0
      if (!Number.isFinite(since))
        throw usageError('Use an ISO date for --since.', 'wl policy report [--since <date>]')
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
      const {
        values,
        positionals: [slug, point, ...extra],
      } = parse(
        rest,
        { json: bool, finding: text, note: text },
        sub === 'review' ? REVIEW : OVERRIDE,
        true,
      )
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
