// Start the correction of one signal as a plan of its own. The words of the source never name the work,
// because anybody can have written them (#551).
import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { taskSlug } from '../plan/naming.js'
import { startPlan } from '../plan/start.js'
import type { Policy } from '../policy/policy.js'
import { CliError, EXIT } from '../shared/errors.js'
import type { Io } from '../shared/io.js'
import { findRun, listRuns } from '../state/runs.js'
import { appendEvent } from '../state/store.js'
import { specPath } from '../workspace/paths.js'
import { placesIn } from './grant.js'
import { sending, textOf } from './send.js'
import { evidenceOf, ownTask, type Place, type Source, signalPreference } from './sources.js'
import { signalText } from './text.js'

/**
 * Plan the correction and return the name of its run. Refuses a signal that has work already. With
 * a policy, it counts again how many that one allows.
 */
export async function startSignal(
  place: Place,
  source: Source,
  id: string,
  io: Io,
  { json, now, policy }: { json?: boolean; now: number; policy?: Policy },
): Promise<string> {
  const { root, store } = place
  const { name } = source
  return sending(
    place,
    name,
    async () => {
      const { item, shown, text } = textOf(place, source, id, io.env, now)
      if (policy) {
        const grant = policy.signals?.find((entry) => entry.source === name)
        if (!grant?.limit || shown.ended || placesIn(place, grant, io.env, now) < 1)
          throw new CliError(
            `The policy leaves no room to start ${id} of ${name}.`,
            EXIT.refused,
            'look at the grant with wl policy show.',
          )
      }
      if (shown.slug)
        throw new CliError(
          `${id} was already started as ${shown.slug}.`,
          EXIT.refused,
          `look at it with wl status ${shown.slug}.`,
        )
      const own = ownTask(root, io.env, { task: shown.task })
      // The text of an issue is on the tracker already, so the plan can have it as it always did.
      const body =
        own && ownTask(root, io.env, item)
          ? signalText(name, item, {
              details: true,
              ...(shown.returned ? { returned: shown.returned } : {}),
            }).body
          : text.body
      const slug = taskSlug(
        `fix ${name} ${id}`,
        `${name}/${id}`,
        (slug) => Boolean(findRun(store, root, slug)) || existsSync(dirname(specPath(root, slug))),
      )
      const lacks =
        item.details &&
        !body.includes('## Details') &&
        signalPreference(place, 'signals-details') !== 'on'
      await startPlan(
        ['--type', 'fix', ...(json ? ['--json'] : []), '--', slug, `Correct ${id} of ${name}`],
        io,
        {
          // A tracker item always has a link in its contract, so one that is missing is empty.
          tracker: {
            id: own?.id ?? `${name}/${id}`,
            title: text.title,
            body,
            url: own?.url ?? '',
          },
          signal: {
            ...{ source: name, item: id, evidence: evidenceOf(item) },
            ...(own ? { task: true as const } : {}),
            ...(policy ? { policy: policy.id } : {}),
          },
        },
      )
      // The work that nobody could reproduce ends here, because the signal says something else now.
      for (const run of listRuns(store, { repo: root }))
        if (
          run.unreproduced &&
          run.phase !== 'dropped' &&
          run.signal?.source === name &&
          run.signal.item === id
        )
          appendEvent(store, run.id, root, {
            type: 'run.dropped',
            reason: `the signal changed, and ${slug} works on it now`,
          })
      if (lacks)
        io.err(
          `The details of ${id} are not in the plan, because they can hold private data. Read them with wl signals show ${name} ${id}, or include them with wl config set signals-details on.`,
        )
      return slug
    },
    true,
  )
}
