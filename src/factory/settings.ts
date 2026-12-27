// The preferences of the factory: those of the repository first, then the person's, then the default.
import { readConfig } from '../check/config.js'
import { SETTINGS, settingIn } from '../check/settings.js'
import { readUserConfig } from '../state/store.js'

type Numeric = 'factory-interval' | 'factory-parallel' | 'factory-restarts'
type Setting =
  | Numeric
  | 'queue-goals'
  | 'factory-pause-after'
  | 'factory-fallback'
  | 'merge-method'
  | 'merge-wait'
  | 'merge-watch'
  | 'expose-wait'
  | 'expose-interval'
  | 'notify-about'
  | 'notify-before'
  | 'notify-quiet'
  | 'notify-summary'
  | 'turn-env'

/** A setting of the factory. The repository wins over the person here. */
export const factoryPreference = (root: string, store: string, key: Setting) =>
  [readConfig(root), readUserConfig(store)]
    .map((layer) => settingIn(layer, key))
    .find((found) => found !== undefined) ?? SETTINGS[key].default

/** A setting of the factory that is a number. The repository wins over the person here. */
export const factorySetting = (root: string, store: string, key: Numeric): number =>
  Number(factoryPreference(root, store, key))
