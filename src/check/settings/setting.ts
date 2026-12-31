// What a setting declares, and the shapes that several of them share.

/** The moments of the work, in the order in which wl config show --all lists them (#487). */
export const MOMENTS = [
  'Queue',
  'Signals',
  'Factory',
  'Plan',
  'Goals',
  'Build',
  'Review',
  'Release',
  'Where things live and how they look',
] as const
export type Moment = (typeof MOMENTS)[number]

export type Parsed = { value: string | number } | { problem: string }

/** A setting with the name of a client. That it is installed is only known where it is used. */
export const clientSetting = (use: string) => ({
  default: '',
  help: `the installed client to use for ${use}`,
  parse: (value: string): Parsed =>
    /^[a-z][a-z0-9-]*$/.test(value) ? { value } : { problem: 'Name a client by its id.' },
})

/**
 * A setting with the name of a model. Any text is good, because only its client knows which ones
 * exist.
 */
export const modelSetting = (use: string) => ({
  default: '',
  help: `the model to use for ${use}`,
  parse: (value: string): Parsed =>
    value.trim()
      ? { value }
      : { problem: 'Name a model or omit --model to use the client default.' },
})

/** A client id is a program known to wl. A model can include a provider and
 * more colons, so only the first colon belongs to the setting. */
export const fallbackList =
  (name: string) =>
  (value: string): Parsed => {
    const given = value.split(',').map((entry) => entry.trim())
    return given.every((entry) => /^[a-z][a-z0-9-]*(?::\S+)?$/.test(entry))
      ? { value: given.join(',') }
      : {
          problem: `${name} needs client ids separated by commas, each one with its model after a colon if you want.`,
        }
  }

export const wholeNumber =
  (key: string, least: number) =>
  (raw: string): Parsed => {
    const value = Number(raw)
    return Number.isSafeInteger(value) && value >= least
      ? { value }
      : { problem: `${key} must be a whole number, ${least} or more.` }
  }

export const sourceNames =
  (setting: string, such: string) =>
  (value: string): Parsed => {
    const names = value.split(',').map((name) => name.trim())
    return names.every((name) => /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name))
      ? { value: [...new Set(names)].join(',') }
      : { problem: `${setting} needs names separated by commas, such as ${such}.` }
  }

/** Everything about one setting, so that a new one is written in a single place. */
export interface Setting {
  when: Moment
  /**
   * Who can set it: the `repository`, with its team or for one person; `any layer`, which is also a
   * person for all their repositories; or only `one person`, for what no repository decides.
   */
  who: 'repository' | 'any layer' | 'one person'
  default: string | number
  /** What it takes, for wl config set and the page of settings. */
  help: string
  /** The value as it is kept, or what is wrong with it and what to write instead. */
  parse(value: string): Parsed
}
