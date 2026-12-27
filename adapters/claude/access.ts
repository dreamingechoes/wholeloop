// Claude Code edits outside its working directory only in the directories the settings add (#460).
import { sep } from 'node:path'
import type { FolderAccess } from '../../src/install/adapter.js'
import { appended, container } from '../settings-edit.js'

const KEY = 'additionalDirectories'

/**
 * How this client is let into a folder: how to tell that it can, the one insertion that allows it
 * and the lines to add by hand.
 */
export const access = (settings: FolderAccess['files']): FolderAccess => ({
  files: settings,
  lines: (folder) => [`{ "permissions": { "${KEY}": [${JSON.stringify(folder)}] } }`],
  allows(text, folder, { home }) {
    try {
      const folders = JSON.parse(text)?.permissions?.[KEY]
      return (
        Array.isArray(folders) &&
        folders.some((entry) => {
          const path = String(entry).replace(/^~(?=\/|$)/, home)
          return folder === path || folder.startsWith(path.endsWith(sep) ? path : path + sep)
        })
      )
    } catch {
      return false
    }
  },
  insertion(text, folder) {
    let parsed: { permissions?: Record<string, unknown> } | null
    try {
      // Claude Code reads plain JSON, so a file with comments is already broken for it.
      parsed = JSON.parse(text)
    } catch {
      return null
    }
    const value = JSON.stringify(folder)
    const list = container(text, ['permissions', KEY])
    if (list) return list.open === '[' ? appended(text, list, value) : null
    // A value of another shape is the person's to correct: a second key would hide it.
    if (parsed?.permissions?.[KEY] !== undefined) return null
    const permissions = container(text, ['permissions'])
    if (permissions)
      return permissions.open === '{' ? appended(text, permissions, `"${KEY}": [${value}]`) : null
    const root = container(text, [])
    return root?.open === '{' && parsed?.permissions === undefined
      ? appended(text, root, `"permissions": { "${KEY}": [${value}] }`)
      : null
  },
})
