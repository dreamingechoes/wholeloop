// Use the configured origin identity even when Git rewrites its transport URL to a local mirror.
import { git } from '../shared/git.js'

export interface RepositoryAddress {
  hostname: string
  project: string
  origin: string
}

export function repositoryAddress(remote: string): RepositoryAddress | null {
  const scp = /^(?:[^@/]+@)?([^:/]+):([\w.-][\w./-]*)$/.exec(remote)
  try {
    const url = new URL(scp ? `ssh://${scp[1]}/${scp[2]}` : remote)
    if (!['https:', 'http:', 'ssh:', 'git:'].includes(url.protocol)) return null
    const project = url.pathname
      .replace(/^\//, '')
      .replace(/\/$/, '')
      .replace(/\.git$/, '')
    if (!url.hostname || !/^[\w.-]+(?:\/[\w.-]+)+$/.test(project)) return null
    const hostname = ['http:', 'https:'].includes(url.protocol) ? url.host : url.hostname
    return {
      hostname,
      project,
      origin: `${url.protocol === 'http:' ? 'http' : 'https'}://${hostname}`,
    }
  } catch {
    return null
  }
}

export function configuredOrigin(root: string): string {
  try {
    return git(root, ['config', '--get', 'remote.origin.url'])
  } catch {
    return ''
  }
}
