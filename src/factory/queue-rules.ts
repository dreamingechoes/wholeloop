// What the settings say about the queue: whose tasks count, which are assigned, and in what order they go.
import { readConfig } from '../check/config.js'
import { SETTINGS, settingIn } from '../check/settings.js'
import { readUserConfig } from '../state/store.js'
import { INCOMPLETE, type Incomplete, parseOrder, type QueueRules } from './order.js'

/**
 * The rules of the queue. Here the repository wins over the person, and what cannot be read is the
 * default.
 */
export function queueRules(
  root: string,
  store: string,
): QueueRules & { incomplete: Incomplete; assigned: boolean } {
  const layers = [readConfig(root), readUserConfig(store)]
  const value = (key: 'queue-order' | 'queue-priorities' | 'queue-incomplete' | 'queue-assigned') =>
    String(
      layers.map((layer) => settingIn(layer, key)).find((found) => found !== undefined) ??
        SETTINGS[key].default,
    )
  return {
    order: parseOrder(value('queue-order')) ?? ['source'],
    priorities: value('queue-priorities').split(','),
    incomplete: INCOMPLETE.find((known) => known === value('queue-incomplete')) ?? 'ask',
    assigned: value('queue-assigned') === 'take',
  }
}
