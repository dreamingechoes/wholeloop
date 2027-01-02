// Records the release of what was merged once its deployment ended well (#647). wl release only writes
// what the host says, so what needs a grant is to go on without the person looking at it.

import { hostFor } from '../hosts/index.js'
import { keptPoints, laterProof } from '../policy/later.js'
import { type Policy, policyForRun } from '../policy/policy.js'
import { release } from '../release/release.js'
import { countsFrom, holdsBack, onHost, record } from '../seen/record.js'
import type { Io } from '../shared/io.js'
import type { RunState } from '../state/run-state.js'
import { findRun, isSound, readableRuns } from '../state/runs.js'
import { appendEvent } from '../state/store.js'
import { takenByFactory } from './escalation.js'
import { lastLook } from './last-look.js'
import { hostWords } from './merge.js'
import type { Factory } from './pass.js'
import type { Notice } from './tell.js'

type Place = Pick<Factory, 'root' | 'store' | 'io' | 'notes'>
const ANSWER_MS = 20_000
/** The host needs a moment to start a deployment. After this, none means that there is none. */
const NONE_MS = 2 * 60_000
const quiet = (io: Io): Io => ({ ...io, unattended: true, out() {}, err() {} })

/** The merge of a change, with what the policy already knows of it. */
function mergeOf({ root, io }: Place, run: RunState) {
  const { policyMerge: merge, pr } = run
  if (merge?.commit) return { commit: merge.commit, at: merge.mergedAt ?? merge.at }
  if (!pr || run.prObservation?.state !== 'MERGED') return null
  const view = hostFor(root, io.env, pr.url).merge(pr)
  return view.mergeCommit && view.mergedAt
    ? { commit: view.mergeCommit.oid, at: view.mergedAt }
    : null
}

/**
 * Record the release of each change that the policy merged and whose deployment ended well. A
 * pipeline that failed leaves it to the person.
 */
export async function releasePass(place: Place, grant: Policy, now: number) {
  const { root, store, io, notes } = place
  const found = { released: [] as string[], notices: [] as Notice[] }
  if (!grant.release || keptPoints(root, store).includes('release')) return found
  const since = countsFrom(store, root)
  for (const run of readableRuns(store, root).filter(isSound)) {
    if (run.phase !== 'in review' || !run.pr || !takenByFactory(run)) continue
    if (!policyForRun(grant, run).release || holdsBack(run, ['merge'], since)) continue
    const { policyMerge: own } = run
    // What broke the branch, or was taken back, is not out.
    if (own && (!own.commit || !own.pipeline || own.pipeline === 'failed' || own.revert)) {
      if (own.commit && own.pipeline === 'failed' && own.over && !own.revert)
        notes.push(`${run.slug} was merged and its pipeline failed. Its release is yours.`)
      continue
    }
    try {
      const merge = mergeOf(place, run)
      if (!merge) continue
      const short = merge.commit.slice(0, 7)
      const { state, contexts } = hostFor(root, io.env, run.pr.url).commitChecks(
        merge.commit,
        run.pr.url,
        Date.now() + ANSWER_MS,
      )
      const left = (text: string) =>
        found.notices.push({
          key: `release ${run.id} ${state}`,
          text: `${run.slug} is not released by the policy. ${text}`,
          next: `Look at the deployment, then run wl release ${run.slug}.`,
          url: run.pr?.url,
        })
      if (state === 'failed') left(`The deployment of ${short} failed: ${contexts.join(', ')}.`)
      if (state === 'absent' && now - Date.parse(merge.at) >= NONE_MS)
        left(`The code host reported no deployment of ${short}, so nobody knows whether it is out.`)
      if (state !== 'completed') continue
      const refused = lastLook(place, grant, 'release')
      if (refused) {
        notes.push(`${run.slug} was not released. ${refused}.`)
        continue
      }
      // A pass that was interrupted decided it already, and only its record is missing.
      if (!run.laterDecisions?.some(({ point }) => point === 'release'))
        appendEvent(store, run.id, root, {
          type: 'policy.released',
          policy: laterProof(grant, 'release', {
            evidence: `Every check and deployment of ${short} ended well.`,
          }),
        })
      if ((await release([run.slug, '--json'], quiet(io))) === 0) {
        found.released.push(run.slug)
        // The release reads the host again, so it can find another commit than the one looked at here.
        const out = findRun(store, root, run.slug)?.merge?.commit
        record(
          { root, store, run: run.id },
          onHost(
            'release',
            short,
            out && out !== merge.commit
              ? `the host has ${out.slice(0, 7)}, and not ${short}`
              : undefined,
          ),
        )
      }
    } catch (error) {
      notes.push(`${run.slug}: ${hostWords(error)} The next pass tries again.`)
    }
  }
  return found
}
