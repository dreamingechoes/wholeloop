// Which guide a model reads (#583). One setting says it with patterns, so a person names a kind of
// model once and wl never has to know any of them.
import { ADAPTERS } from '../../adapters/index.js'
import {
  type Config,
  readProjectConfig,
  readSharedConfig,
  sharedConfigAt,
  unsharedConfig,
} from '../check/config.js'
import { settingIn } from '../check/settings.js'
import { PERSONAL, REPOSITORY } from '../run/choice.js'
import { readUserConfig } from '../state/store.js'
import { STANDARD } from './files.js'
import { type Rule, rulesOf } from './rules.js'

/** Who will read it. Without a model, the client did not say which one answers. */
export interface Reader {
  client?: string
  model?: string | null
}
interface Chosen {
  name: string
  /** What chose it, as a person would say it. Null when nothing did. */
  from: string | null
  /** A rule that names a model could not be tried. */
  unknown?: true
}
export interface FromRule extends Rule {
  from: string
}

const text = (pattern: string) =>
  new RegExp(
    `^${pattern
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`,
  )

/** A name before a colon is a client only when wl knows it, because a model can have colons too. */
export function splitPattern(
  pattern: string,
  clients: readonly string[],
): { client?: string; model: string } {
  const at = pattern.indexOf(':')
  const client = pattern.slice(0, Math.max(at, 0))
  return clients.includes(client) && at < pattern.length - 1
    ? { client, model: pattern.slice(at + 1) }
    : { model: pattern }
}

/** The first rule that names the model. Pure. */
export function chooseGuide(
  rules: readonly FromRule[],
  reader: Reader,
  given: string | undefined,
  clients: readonly string[],
): Chosen {
  if (given) return { name: given, from: '--guide' }
  let unknown = false
  for (const { pattern, name, from } of rules) {
    const { client, model } = splitPattern(pattern, clients)
    if (client && client !== reader.client) continue
    if (/^\*+$/.test(model) || (reader.model && text(model).test(reader.model)))
      return { name, from, ...(unknown ? { unknown } : {}) }
    unknown ||= !reader.model
  }
  return { name: STANDARD, from: null, ...(unknown ? { unknown } : {}) }
}

/** The shared settings of the base. What nobody committed yet still counts for who wrote it. */
const configFor = (root: string, base: string) =>
  sharedConfigAt(root, base) ?? (unsharedConfig(root) ? readSharedConfig(root) : null)

/** The rules in force, in the order in which they are tried. With a base, the shared ones it had. */
export function guideRules(root: string | null, store: string, base?: string): FromRule[] {
  const of = (config: Config | null, from: string) =>
    rulesOf(settingIn(config, 'guides')).map((rule) => ({ ...rule, from }))
  return [
    ...(root
      ? [
          ...of(base ? configFor(root, base) : readSharedConfig(root), REPOSITORY),
          ...of(readProjectConfig(root), REPOSITORY),
        ]
      : []),
    ...of(readUserConfig(store), PERSONAL),
  ]
}

/** The clients that a rule can name. */
export const knownClients = () => Object.keys(ADAPTERS)
