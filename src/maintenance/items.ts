// What the routine command prints is data from outside. It is judged whole, so a proposal never
// comes from an output that wl understood only in part.
import type { proposal } from '../contracts/maintenance.js'
import type { Value } from '../contracts/schema.js'
import { jsonEntries } from '../shared/json-entries.js'
import { markdownSection } from '../shared/markdown-headings.js'
import { webUrl } from '../shared/web-url.js'

export type Item = Omit<Value<typeof proposal>, 'foundAt'>

/** A package can be called @scope/name, and a version can have a plus sign. */
const ID = /^[a-z0-9@][a-z0-9@._+/-]*$/i

/** The proposals in an output, or what is wrong with it. */
export function parseItems(text: string): Item[] | string {
  const entries = jsonEntries(text)
  if (!entries) return 'It has to print a JSON list, or one JSON object per line.'
  const items = new Map<string, Item>()
  for (const [index, entry] of entries.entries()) {
    const { id, title, body, url } = (entry ?? {}) as Record<string, unknown>
    const where = typeof id === 'string' && ID.test(id) ? `Item ${id}` : `Item number ${index + 1}`
    if (typeof id !== 'string' || !ID.test(id))
      return `${where} needs a stable id of letters, digits and . _ + / @ - signs.`
    if (typeof title !== 'string' || !title.trim() || /[\r\n]/.test(title.trim()))
      return `${where} needs a title in one line.`
    if (typeof body !== 'string' || !body.trim()) return `${where} needs a body with its evidence.`
    const link = typeof url === 'string' ? webUrl(url)?.href : undefined
    if (url !== undefined && url !== null && !link) return `${where} needs an HTTP link, or no url.`
    const item = { id, title: title.trim(), body, ...(link ? { url: link } : {}) }
    const prior = items.get(id)
    if (prior && JSON.stringify(prior) !== JSON.stringify(item))
      return `${where} appears twice with different contents.`
    items.set(id, item)
  }
  return [...items.values()]
}

/** The Type line of an item, as it was written. */
export const writtenType = (body: string) => /^Type:\s*(\w+)\s*$/im.exec(body)?.[1]?.toLowerCase()

/** A policy can only approve a spec that keeps written criteria, so an item needs some. */
export const hasCriteria = (body: string) =>
  /^\s*[-*] \[ \] \S/m.test(markdownSection(body, 'Acceptance criteria') ?? '')
