// Every setting that wl has, joined from the files that declare them, and what each file of a person or a
// team says about them.
import type { Kind } from '../angles/files.js'
import { didYouMean } from '../shared/suggest.js'
import { parseRule } from '../signals/rules.js'
import type { Config } from './config.js'
import { checksSettings } from './settings/checks.js'
import { factorySettings } from './settings/factory.js'
import { modelsSettings } from './settings/models.js'
import { placesSettings } from './settings/places.js'
import { queueSettings } from './settings/queue.js'
import { reviewsSettings } from './settings/reviews.js'
import { MOMENTS, type Moment, type Parsed, wholeNumber } from './settings/setting.js'
import { workSettings } from './settings/work.js'

/**
 * Every preference a repository can set, with its default (#55): a team changes them with
 * wl config set. Guarantees, such as committing exactly the tree that passed, are never here.
 * Each one is declared once, and the lists below are read from that.
 */
export const SETTINGS = {
  ...workSettings,
  ...modelsSettings,
  ...reviewsSettings,
  ...placesSettings,
  ...queueSettings,
  ...factorySettings,
  ...checksSettings,
} as const

export type SettingKey = keyof typeof SETTINGS

export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[]

/** The settings under the moment when each one matters, for wl config show --all (#487). */
export const SETTING_MOMENTS: readonly { title: Moment; keys: readonly SettingKey[] }[] =
  MOMENTS.map((title) => ({
    title,
    keys: SETTING_KEYS.filter((key) => SETTINGS[key].when === title),
  }))

/** The settings a person can also keep for every repository, besides branch and approvals. */
export const RUN_SETTINGS: readonly string[] = SETTING_KEYS.filter(
  (key) => SETTINGS[key].who !== 'repository',
)

type AngleField = 'client' | 'model' | 'minimum'

/** A choice for one angle, such as review.security.model (#521) or research.usage.client (#526). */
export function angleSetting(key: string): { kind: Kind; angle: string; field: AngleField } | null {
  const [, kind, angle = '', field] =
    /^(review|research|plan)\.([^.]*)\.(client|model|minimum)$/.exec(key) ?? []
  // A brief has no score, so nothing there can have a minimum.
  return kind && !(kind === 'research' && field === 'minimum')
    ? { kind: kind as Kind, angle, field: field as AngleField }
    : null
}

/** The settings of single angles in one file, which have no place in the fixed list. */
export const angleSettings = (config: Config | null | undefined) =>
  Object.entries(config ?? {}).flatMap(([key, value]) =>
    angleSetting(key) && ((typeof value === 'string' && value.trim()) || typeof value === 'number')
      ? [{ key, value: String(value) }]
      : [],
  )

const RULE_FIELDS = ['when', 'ignore', 'urgent'] as const

type SignalField = (typeof RULE_FIELDS)[number] | 'per-day'

/**
 * How many tasks a source can make in a day when nobody said it. A source with a mistake would
 * otherwise fill the tracker.
 */
export const DEFAULT_PER_DAY = 3

/** What one source of failures has of its own, such as signals.app-errors.when (#551). */
export function signalSetting(key: string): { source: string; field: SignalField } | null {
  const [, source = '', field] =
    /^signals\.([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\.(when|ignore|urgent|per-day)$/.exec(key) ?? []
  return field ? { source, field: field as SignalField } : null
}

function parseSignalSetting(key: string, field: SignalField, raw: string): Parsed {
  if (field === 'per-day') return wholeNumber(key, 1)(raw)
  if (raw === 'none') return { value: raw }
  const read = parseRule(raw)
  return 'problem' in read
    ? { problem: `${key} cannot be used: ${read.problem}.` }
    : { value: raw.replace(/\s+/g, ' ') }
}

/** The settings of single angles and of single sources, which have no place in the fixed list. */
export const ownSettings = (config: Config | null | undefined) => [
  ...angleSettings(config),
  ...Object.entries(config ?? {}).flatMap(([key, value]) =>
    signalSetting(key) && ((typeof value === 'string' && value.trim()) || typeof value === 'number')
      ? [{ key, value: String(value) }]
      : [],
  ),
]

/** The config with one setting changed, or the reason it cannot be. Pure. */
export function withSetting(
  config: Config | null,
  key: string,
  raw: string,
): { config: Config } | { problem: string; meant?: true } {
  const own = angleSetting(key)
  if (own) {
    const parsed = SETTINGS[`review-${own.field}`].parse(raw.trim())
    return 'problem' in parsed ? parsed : { config: { ...config, [key]: parsed.value } }
  }
  const signal = signalSetting(key)
  if (signal) {
    const parsed = parseSignalSetting(key, signal.field, raw.trim())
    return 'problem' in parsed ? parsed : { config: { ...config, [key]: parsed.value } }
  }
  if (!(SETTING_KEYS as string[]).includes(key)) {
    const meant = didYouMean(key, SETTING_KEYS)
    return {
      problem: `Unknown setting ${key}. ${meant ?? `The settings are ${SETTING_KEYS.join(', ')}.`}`,
      ...(meant ? { meant: true } : {}),
    }
  }
  const parsed = SETTINGS[key as SettingKey].parse(raw.trim())
  if ('problem' in parsed) return { problem: parsed.problem }
  return { config: { ...config, [key]: parsed.value } }
}

// Keep presets out of settingIn: an implied value in one file must never
// mask an explicit choice in another layer.
const full: Partial<Record<SettingKey, string | number>> = {
  'research-angles': 'on',
  'plan-minimum': 8,
  qa: 'on',
  'review-minimum': 8,
}

/** Return only an explicit, valid value so a file cannot hide a choice in another layer. */
export function settingIn(config: Config | null, key: SettingKey) {
  const stored = config?.[key]
  return (typeof stored === 'string' || typeof stored === 'number') &&
    !('problem' in SETTINGS[key].parse(String(stored)))
    ? stored
    : undefined
}

/** Resolve one choice across layers in priority order, before applying the flow. */
export function resolvedSetting(key: SettingKey, ...layers: (Config | null)[]) {
  const explicit = (name: SettingKey) =>
    layers.map((layer) => settingIn(layer, name)).find((value) => value !== undefined)
  const value = explicit(key)
  if (value !== undefined) return { key, value, source: 'file' as const }
  const preset = full[key]
  if (preset !== undefined && explicit('flow') === 'full')
    return { key, value: preset, source: 'default' as const, flow: true as const }
  return { key, value: SETTINGS[key].default, source: 'default' as const }
}

/** Resolve defaults after explicit choices, keeping their provenance. */
export function settingValues(config: Config | null, user: Config | null = null) {
  return SETTING_KEYS.map((key) =>
    resolvedSetting(key, config, key === 'flow' || key in full ? user : null),
  )
}

type PersonalKey = {
  [K in SettingKey]: (typeof SETTINGS)[K]['who'] extends 'one person' ? K : never
}[SettingKey]

/** What is about the person and not about a repository, so no repository or team can set it. */
export const isPersonal = (key: string): key is PersonalKey =>
  SETTING_KEYS.some((known) => known === key && SETTINGS[known].who === 'one person')
