// OpenCode asks before it leaves the project unless a rule allows the directory (#460).
import type { FolderAccess } from '../../src/install/adapter.js'
import { appended, container } from '../settings-edit.js'
import { parseSettings } from './rules.js'

const ACTION = 'external_directory'
const rule = (folder: string) =>
  JSON.stringify({ action: ACTION, resource: `${folder}/*`, effect: 'allow' })

/** How this client is let into a folder, in the two forms that its settings have had. */
export const access = (settings: FolderAccess['files']): FolderAccess => ({
  files: settings,
  lines: (folder) => [`{ "permissions": [${rule(folder)}] }`],
  allows(text, folder) {
    try {
      const parsed = parseSettings(text)
      const rules = Array.isArray(parsed?.permissions)
        ? parsed.permissions
        : Object.entries(parsed?.permission?.[ACTION] ?? {}).map(([resource, effect]) => ({
            action: ACTION,
            resource,
            effect,
          }))
      let allowed = false
      // The last rule that matches decides, so a later refusal takes the folder away again.
      for (const { action, resource, effect } of rules) {
        if ((action !== ACTION && action !== '*') || typeof resource !== 'string') continue
        const covers =
          resource === '*' ||
          (resource.endsWith('/*') && `${folder}/`.startsWith(resource.slice(0, -1)))
        if (covers) allowed = effect === 'allow'
      }
      return allowed
    } catch {
      return false
    }
  },
  insertion(text, folder) {
    let parsed: Record<string, unknown> | null = null
    try {
      parsed = parseSettings(text)
    } catch {
      return null
    }
    // The older map of permissions has its own shape, and mixing the two changes what applies.
    if (!parsed || typeof parsed !== 'object' || 'permission' in parsed) return null
    const list = container(text, ['permissions'])
    if (list) return list.open === '[' ? appended(text, list, rule(folder)) : null
    const root = container(text, [])
    return root?.open === '{' && !('permissions' in parsed)
      ? appended(text, root, `"permissions": [${rule(folder)}]`)
      : null
  },
})
