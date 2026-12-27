// A criterion names a script as `.wholeloop/work/<slug>/...`, whatever the layout and wherever it
// runs (#463). A build checkout has a link there. Anywhere else, such as the person's checkout
// after the release, the command is pointed at the real folder instead: a link would be a file
// that wl leaves in a checkout that is not its own.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { mainRoot } from '../shared/git.js'
import { WORK_DIR, workFolder } from '../workspace/paths.js'

type Quote = '' | "'" | '"'

/** A path as text of a shell command, for the quotes that are open where it goes. */
function quotedFor(path: string, quote: Quote): string {
  if (quote === "'") return path.replaceAll("'", "'\\''")
  if (quote === '"') return path.replace(/["$`\\]/g, '\\$&')
  return path.replace(/[^A-Za-z0-9_@%+=:,./-]/g, '\\$&')
}

/** The command with each work folder that `folderOf` knows replaced by its real path. Pure. */
export function withScriptPaths(
  command: string,
  folderOf: (slug: string) => string | null,
): string {
  const name = /^(?:\.\/)?\.wholeloop\/work\/([a-z0-9][a-z0-9-]*)(?=\/)/
  let quote: Quote = ''
  let result = ''
  for (let at = 0; at < command.length; ) {
    const before = command[at - 1] ?? ' '
    const found = /[\s'"=(:;&|<>`]/.test(before) ? name.exec(command.slice(at)) : null
    const folder = found?.[1] ? folderOf(found[1]) : null
    if (found && folder) {
      result += quotedFor(folder, quote)
      at += found[0].length
      continue
    }
    const char = command[at] ?? ''
    if (char === '\\' && quote !== "'") {
      result += command.slice(at, at + 2)
      at += 2
      continue
    }
    if (char === quote) quote = ''
    else if (!quote && (char === "'" || char === '"')) quote = char
    result += char
    at += 1
  }
  return result
}

/** The command as it can run in a checkout, with every script it names found. */
export function locateScripts(command: string, cwd: string): string {
  if (!command.includes('.wholeloop/work/')) return command
  const root = mainRoot(cwd)
  return withScriptPaths(command, (slug) => {
    if (!root || existsSync(join(cwd, WORK_DIR, slug))) return null
    const folder = workFolder(root, slug)
    return existsSync(folder) ? folder : null
  })
}
