// The adapters share JSON-line framing, while each interprets its own native events.
import { existsSync } from 'node:fs'
import { basename, isAbsolute, normalize, relative, sep } from 'node:path'
import type { HeadlessTraceContext } from '../src/install/adapter.js'

type Fields = Record<string, unknown>

/**
 * The value when it is an object, and undefined for anything else, because the output of a client
 * is not ours to trust.
 */
export const object = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : undefined

/** The value when it is text, and undefined for anything else. */
export const string = (value: unknown) => (typeof value === 'string' ? value : undefined)

/** The text of an error in any of the shapes in which the clients give it. */
export const message = (value: unknown) =>
  string(object(object(value)?.data)?.message) ?? string(object(value)?.message) ?? string(value)

/** Whether an error is about something that the client was not allowed to do. */
export const permissionRefused = (value: unknown) =>
  /denied|permission|rejected/i.test(message(value) ?? string(object(value)?.name) ?? '')

/** Display relative to the closest known root. With no root, only the file name is safe. */
export function tracePath(path: string, context?: HeadlessTraceContext): string {
  if (!isAbsolute(path)) return normalize(path)
  if (!context) return basename(path) || '.'
  const paths = [...new Set([context.cwd, ...context.roots])]
    .map((root) => ({ root, path: relative(root, path) || '.' }))
    .sort((a, b) => {
      const outside = (value: string) => value.split(sep).filter((part) => part === '..').length
      return outside(a.path) - outside(b.path) || b.root.length - a.root.length
    })
  return paths[0]?.path ?? basename(path)
}

/** Native file tools use different spellings for paths, including patches with several files. */
export function fileCommands(tool: string, input: unknown, context?: HeadlessTraceContext) {
  let fields = object(input)
  if (typeof input === 'string') {
    try {
      fields = object(JSON.parse(input))
    } catch {
      /* A non-JSON argument has no named path. */
    }
  }
  const paths = [
    'path',
    'filePath',
    'file_path',
    'notebook_path',
    'paths',
    'filePaths',
    'file_paths',
  ].flatMap((key) => {
    const value = fields?.[key]
    return Array.isArray(value)
      ? value.filter((path): path is string => typeof path === 'string')
      : typeof value === 'string'
        ? [value]
        : []
  })
  const patch = string(fields?.patchText) ?? string(fields?.patch) ?? ''
  for (const match of patch.matchAll(
    /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm,
  ))
    if (match[1]) paths.push(match[1])
  const reads = /^(?:read|read_file|glob|grep|list)$/i.test(tool)
  // A search without a folder is of the current one, unless its pattern names another.
  if (reads && !paths.some(Boolean))
    paths.push((/^glob$/i.test(tool) && string(fields?.pattern)) || '.')
  return [...new Set(paths.filter(Boolean))].map((path) => ({
    command: `${tool} ${tracePath(path, context)}`,
    refused: true,
    ...(reads ? { read: path } : {}),
  }))
}

/** Shell traces still name the command; their absolute path arguments use the same display. */
export function refusedCommand(command: string, context?: HeadlessTraceContext): string {
  // A substitution has slashes of its own. Only what starts at a real folder is a path in there.
  const expressions = [...command.matchAll(/(['"])[\d$,]*s([^\w\s\\'"]).*?\1/gs)].map(
    ({ index, 0: text }) => ({ from: index, to: index + text.length }),
  )
  return command.replace(/(?<![\w:/])\/[^\s"'`;&|<>]+/g, (path, at: number) =>
    // A device is the same from every folder, and a comment of a program is no path.
    /^\/(?:dev\/(?:null|std\w+)|\/*)$/.test(path) ||
    (expressions.some(({ from, to }) => at > from && at < to) &&
      !existsSync(`/${path.split('/')[1]}`))
      ? path
      : tracePath(path, context),
  )
}

/**
 * Each JSON line of an output. What is not one is skipped, such as the last line of a turn that was
 * cut.
 */
export function* records(output: string) {
  for (const line of output.split('\n')) {
    if (!line.startsWith('{')) continue
    try {
      const row = object(JSON.parse(line))
      if (row) yield row
    } catch {
      // A diagnostic line or interrupted trailing record does not describe a native action.
    }
  }
}

/**
 * Count a command used for file contents, never navigation or viewing the supplied patch. A client can
 * show it as the quoted text of a shell.
 */
export function inspectsFile(command: string) {
  return /(?:^|[\s;&|]|\s-l?c ['"])(?:[^\s;&|'"]*\/)?(?:cat|bat|head|tail|less|more|sed|awk|nl|cut|wc|jq|grep|ag|ripgrep|rg|git (?:show|blame|grep))\s+(?!.*--files(?:\s|$))\S/.test(
    command,
  )
}
