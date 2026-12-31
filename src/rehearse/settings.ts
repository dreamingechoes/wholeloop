// What of the person goes into the invented project of a trial (#688): how much is asked of a change and
// what stays with them. Nothing that names a command, a file or a model goes, because it would run.
import { angleFolder } from '../angles/files.js'
import { type Config, readProjectConfig, readSharedConfig } from '../check/config.js'
import type { SettingKey } from '../check/settings.js'
import { angleFiles, angleText, type Reviewed } from '../review/angle-files.js'
import type { Angle } from '../review/angles.js'
import { readUserConfig } from '../state/store.js'

const CARRIED: readonly SettingKey[] = [
  ...(['flow', 'qa', 'qa-rounds', 'qa-readers'] as const),
  ...(['approvals', 'limit', 'branch', 'verify', 'worktrees', 'test-sensitivity'] as const),
  ...([
    'run-review',
    'review-angles',
    'review-minimum',
    'review-rounds',
    'review-parallel',
  ] as const),
  ...(['plan-angles', 'plan-minimum', 'plan-rounds', 'attribution'] as const),
  ...(['reserved-for', 'reserved-limit', 'reserved-rounds'] as const),
  ...(['queue-order', 'queue-priorities', 'queue-incomplete', 'queue-states'] as const),
  ...(['queue-assigned', 'queue-authors', 'factory-parallel', 'factory-pause-after'] as const),
  ...(['merge-method', 'merge-wait', 'merge-watch', 'expose-interval', 'policy-person'] as const),
]
const OF_ANGLE = /^(?:review|plan)\.[a-z0-9-]+\.minimum$/

const carried = (config: Config | null): Config =>
  Object.fromEntries(
    Object.entries(config ?? {})
      .filter(([key]) => (CARRIED as readonly string[]).includes(key) || OF_ANGLE.test(key))
      .sort(([a], [b]) => a.localeCompare(b)),
  )

export interface Carried {
  /** What the repository asks of everybody, and what this person adds. They are read in their layers. */
  shared: Config
  person: Config
  /** The questions that somebody wrote, by the file where the invented project has them. */
  angles: Record<string, string>
}

/**
 * The settings that the trial takes. It is a closed list, so a new setting stays out until somebody
 * adds it.
 */
export function carriedSettings(root: string, store: string, env: NodeJS.ProcessEnv): Carried {
  const own = (kind: Reviewed) =>
    [...angleFiles(root, env, undefined, kind).angles.values()].filter(
      ({ source }) => source !== 'built-in',
    )
  // Its question is only text for the script. The model that it names would be a real one.
  const plain = ({ client: _client, model: _model, when: _when, ...angle }: Angle) => angle as Angle
  return {
    shared: carried(readSharedConfig(root)),
    person: carried({ ...readUserConfig(store), ...readProjectConfig(root) }),
    angles: Object.fromEntries(
      (['review', 'plan'] as const).flatMap((kind) =>
        own(kind).map((angle) => [
          `${angleFolder(kind)}/${angle.name}.md`,
          angleText(plain(angle)),
        ]),
      ),
    ),
  }
}
