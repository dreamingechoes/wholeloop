// What the factory does with the sources of a grant in one pass. It reads only a command that the
// person could see when they granted the policy, with the rules that it had then (#551).
import { lastLook } from '../factory/last-look.js'
import type { Policy } from '../policy/policy.js'
import { sendDeserving } from './send.js'
import {
  type Place,
  readSource,
  recordOf,
  signalPreference,
  signalsAction,
  sourcesOf,
} from './sources.js'

/** The sources that a grant covers, as they are now. */
export const grantedSources = (place: Place): NonNullable<Policy['signals']> =>
  sourcesOf(place)
    .filter(({ channel, rules }) => channel === 'command' && !rules.problem)
    .map(({ name, fingerprint }) => ({ source: name, command: fingerprint }))

/**
 * Read each granted source whose time has come, and make its tasks when the settings say so. What
 * fails is a note.
 */
export async function signalsPass(
  place: Place,
  { id, signals = [], task }: Pick<Policy, 'id' | 'signals' | 'task'>,
  env: NodeJS.ProcessEnv,
  now: number,
  notes: string[],
): Promise<void> {
  if (!signals.length) return
  try {
    const every = Number(signalPreference(place, 'signals-interval')) * 60_000
    const creates = signalsAction(place) === 'create'
    const sources = sourcesOf(place)
    await Promise.all(
      signals.map(async (granted) => {
        const note = (text: string) => notes.push(`Signals of ${granted.source}: ${text}`)
        const source = sources.find(
          ({ name, channel }) => name === granted.source && channel === 'command',
        )
        if (!source) return note('It is no longer bound to a command.')
        if (source.fingerprint !== granted.command)
          return note(
            'Its command or its rules changed after the grant. Review them and grant a policy again.',
          )
        const last = recordOf(place, source.name)
        if (last?.command === granted.command && now - Date.parse(last.readAt) < every) {
          if (last.problem) note(last.problem)
          return
        }
        const problem = await readSource(place, source, env, now)
        if (problem) return note(problem)
        if (creates)
          await sendDeserving(place, source, env, now, notes, {
            ...(task ? { task } : {}),
            look: () => lastLook(place, { id }, 'task'),
          })
      }),
    )
  } catch {
    // A signal must not keep the queue from its work.
    notes.push('The signals could not be read. The next pass tries again.')
  }
}
