// A bound result selector reads one value without evaluating an expression or copying the response.
import { metricValue } from '../metrics/value.js'

const PATH = /^\$(?:\.[\w-]+|\[\d+\])*$/
const PATTERN = 're:'
export type ToolReading = { args: string; value: string; fields?: Readonly<Record<string, string>> }

/**
 * A tool is always the server and its name, because two servers can have a tool with the same one.
 */
export const TOOL_NAME = /^[a-z0-9_-]+\.[a-z0-9_-]+$/i

/** The arguments of a tool, or null when they are not a JSON object. */
export function toolArguments(source: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(source)
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

/** Fills the placeholders inside string values, so a quote in a text cannot change the call. */
export const filledArguments = (args: string, values: Readonly<Record<string, string>>): string =>
  JSON.stringify(toolArguments(args), (_name, value: unknown) =>
    typeof value === 'string'
      ? value.replace(/\{[a-z]+(?:-[a-z]+)*\}/g, (name) => values[name] ?? name)
      : value,
  )

/** The tool can call a field by another name. Only the names of the fields that wl reads count. */
export const validFields = (fields: unknown, known: readonly string[]): boolean =>
  Boolean(fields) &&
  typeof fields === 'object' &&
  Object.entries(fields as object).every(
    ([name, path]) =>
      known.includes(name) && typeof path === 'string' && /^[\w-]+(?:\.[\w-]+)*$/.test(path),
  )

/** Whether a selector can be used: a path or an expression. */
export function validSelector(value: string): boolean {
  if (PATH.test(value)) return true
  if (!value.startsWith(PATTERN) || value.length <= PATTERN.length) return false
  try {
    new RegExp(value.slice(PATTERN.length))
    return true
  } catch {
    return false
  }
}

/**
 * The value in a place of an answer, or undefined. It reads only what the answer has of its own.
 */
export function atPath(value: unknown, path: string): unknown {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return undefined
    }
  }
  for (const [, field, index] of path.matchAll(/\.([\w-]+)|\[(\d+)\]/g)) {
    const key = field ?? index
    if (!key || !value || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined
    value = (value as Record<string, unknown>)[key]
  }
  return value
}

/** What the selector takes from an answer, whatever its type. */
export function selectedToolResult(result: unknown, selector: string) {
  const found = selector.startsWith(PATTERN)
    ? typeof result === 'string' && new RegExp(selector.slice(PATTERN.length)).exec(result)
    : atPath(result, selector)
  return Array.isArray(found) && selector.startsWith(PATTERN) ? (found[1] ?? found[0]) : found
}

/**
 * What the selector takes from an answer, as a number with its unit, or null when it is not one.
 */
export function toolValue(result: unknown, selector: string) {
  const value = selectedToolResult(result, selector)
  return typeof value === 'number' || typeof value === 'string' ? metricValue(String(value)) : null
}

/** Without a selector, preserve the line protocol of existing command bindings. */
export function commandValue(output: string, selector?: string) {
  return selector
    ? toolValue(output, selector)
    : metricValue(output.trimEnd().split('\n').at(-1) ?? '')
}
