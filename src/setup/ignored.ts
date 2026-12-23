// A new worktree has what Git keeps and nothing else (#483). A file with local settings that Git
// ignores is what a build misses there most often.
import { dirname, relative } from 'node:path'
import { ADAPTERS } from '../../adapters/index.js'
import { git } from '../shared/git.js'

// Only names that hold settings: most ignored files are caches and results, which a build makes again.
const SETTINGS_FILE =
  /^(?:\.env(?:\..+)?|\.envrc|\.dev\.vars|\.npmrc|master\.key|local\.settings\.json|.+\.local\.(?:json|ya?ml|toml)|.+\.key)$/

/** Every ignored file outside the folders that Git ignores whole, such as installed packages. */
export function ignoredFiles(root: string): string[] {
  try {
    return git(root, [
      'ls-files',
      '--others',
      '--ignored',
      '--exclude-standard',
      '--directory',
      '-z',
    ])
      .split('\0')
      .filter((path) => path && !path.endsWith('/') && !path.startsWith('.wholeloop/'))
  } catch {
    return []
  }
}

/** What a client keeps in a repository is for the checkout it runs in, and wl install writes there. */
const clientFolders = (root: string) =>
  Object.values(ADAPTERS).map(
    (adapter) =>
      `${relative(root, dirname(adapter.skillsDir('project', { root, home: root, env: {} })))}/`,
  )

/** The setting separates its paths with spaces, so one with a space cannot be in it. */
export function ignoredSettings(root: string): string[] {
  const folders = clientFolders(root)
  return ignoredFiles(root).filter(
    (path) =>
      !/[\s,]/.test(path) &&
      !folders.some((folder) => path.startsWith(folder)) &&
      SETTINGS_FILE.test(path.split('/').at(-1) ?? ''),
  )
}

/** The ignored files that some output names, by their path or by a name long enough to be theirs. */
export function namedIn(output: string, files: readonly string[]): string[] {
  return files.filter((path) => {
    const name = path.split('/').at(-1) ?? ''
    const mentions = (text: string) =>
      new RegExp(
        `(?<![\\w.-])${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-]|\\.\\w)`,
      ).test(output)
    return mentions(path) || (name.length > 3 && mentions(name))
  })
}
