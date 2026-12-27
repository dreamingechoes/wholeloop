// Select from the repository's configured origin, with a repository setting taking precedence.
import { readConfig } from '../check/config.js'
import { CliError, EXIT } from '../shared/errors.js'
import { configuredOrigin } from '../shared/git.js'
import { github } from './github.js'
import { gitlab } from './gitlab.js'
import { repositoryAddress } from './remote.js'
import type { HostId } from './types.js'

/**
 * Which host a repository uses and what says so. GitHub is only the default when nothing else does.
 */
export function hostChoice(root: string) {
  const address = repositoryAddress(configuredOrigin(root))
  const configured = readConfig(root)?.host
  if (configured !== undefined && configured !== 'github' && configured !== 'gitlab')
    throw new CliError(
      'host must be github or gitlab.',
      EXIT.refused,
      'set it with wl config set host github|gitlab.',
    )
  const hostname = address?.hostname.toLowerCase() ?? ''
  const detected =
    hostname === 'github.com' ? 'github' : hostname.includes('gitlab') ? 'gitlab' : null
  const id: HostId = configured ?? detected ?? 'github'
  const source = configured
    ? ('setting' as const)
    : detected
      ? ('origin' as const)
      : ('default' as const)
  return { id, source, address }
}

/**
 * The code host of a repository. With the address of a recorded change it refuses another host, so
 * that nothing is read or written in the wrong place.
 */
export function hostFor(root: string, env: NodeJS.ProcessEnv, recordedUrl?: string) {
  const choice = hostChoice(root)
  if (recordedUrl) {
    const recorded = /\/-\/merge_requests\/\d+\/?$/.test(recordedUrl)
      ? 'gitlab'
      : /\/pull\/\d+\/?$/.test(recordedUrl)
        ? 'github'
        : null
    if (recorded && recorded !== choice.id)
      throw new CliError(
        'The recorded change request belongs to a different code host.',
        EXIT.refused,
        'restore the host choice for this run before continuing.',
      )
  }
  return choice.id === 'gitlab' ? gitlab(root, env, choice.address) : github(root, env)
}
