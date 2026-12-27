// Codex writes outside its workspace only in the roots its sandbox lists (#460). There is no TOML
// parser here, so wl changes only the plain forms it can recognise and prints the lines otherwise.
import { sep } from 'node:path'
import type { FolderAccess } from '../../src/install/adapter.js'
import type { Insertion } from '../settings-edit.js'

const TABLE = 'sandbox_workspace_write'
const HEADER = new RegExp(`^\\[${TABLE}\\][ \\t]*(?:#.*)?$`, 'gm')
const ROOTS = /^[ \t]*writable_roots[ \t]*=[ \t]*\[/m

/** The table's own lines, from the end of its header to the next one. */
function table(text: string): { start: number; body: string } | null {
  const [header, ...more] = text.matchAll(HEADER)
  if (!header || more.length) return null
  const start = header.index + header[0].length
  const next = text.slice(start).search(/^[ \t]*\[/m)
  return { start, body: next < 0 ? text.slice(start) : text.slice(start, start + next) }
}

const quoted = (text: string) => [...text.matchAll(/"((?:\\.|[^"\\])*)"|'([^']*)'/g)]

/**
 * How this client is let into a folder. It changes only the forms that it knows how to change, and
 * gives the lines for any other.
 */
export const access = (settings: FolderAccess['files']): FolderAccess => ({
  files: settings,
  lines: (folder) => [`[${TABLE}]`, `writable_roots = [${JSON.stringify(folder)}]`],
  allows(text, folder, { home }) {
    const plain = text.replace(/^[ \t]*#.*$/gm, '')
    if (/^sandbox_mode[ \t]*=[ \t]*["']danger-full-access["']/m.test(plain)) return true
    // A permission profile lists its folders in tables of its own.
    const listed = /^[ \t]*\[permissions\./m.test(plain) ? plain : (table(plain)?.body ?? '')
    const from = listed === plain ? 0 : listed.search(ROOTS)
    if (from < 0) return false
    const rest = listed.slice(from)
    const list = listed === plain ? plain : rest.slice(0, rest.indexOf(']') + 1)
    return quoted(list).some(([, double, single]) => {
      const path = (double ?? single ?? '').replace(/^~(?=\/)/, home)
      return path.startsWith(sep) && (folder === path || folder.startsWith(`${path}${sep}`))
    })
  },
  insertion(text, folder): Insertion | null {
    const value = JSON.stringify(folder)
    const plain = text.replace(/^[ \t]*#.*$/gm, '')
    // Any of these can define the same table elsewhere, or hide its header inside a string.
    if (
      /"""|'''/.test(text) ||
      /^[ \t]*\[permissions[.\]]/m.test(plain) ||
      new RegExp(`^[ \\t]*(?:default_permissions[ \\t]*=|${TABLE}[ \\t]*[.=])`, 'm').test(plain) ||
      (plain.includes(`[${TABLE}`) && !table(text))
    )
      return null
    const found = table(text)
    if (!found) {
      const end = text && !text.endsWith('\n') ? '\n' : ''
      return {
        at: text.length,
        text: `${end}${text.trim() ? '\n' : ''}[${TABLE}]\nwritable_roots = [${value}]\n`,
      }
    }
    const roots = ROOTS.exec(found.body)
    if (!roots) return { at: found.start, text: `\nwritable_roots = [${value}]` }
    const at = found.start + roots.index + roots[0].length
    return { at, text: /^\s*\]/.test(text.slice(at)) ? value : `${value}, ` }
  },
})
