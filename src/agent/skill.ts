// Use the reader's client for skill prompts. Outside a session, an install record is enough to
// choose a format only when one client is installed (#193).
import { homedir } from 'node:os'
import { ADAPTERS, DEFAULT_ADAPTER } from '../../adapters/index.js'
import type { AdapterContext, ClientAdapter } from '../install/adapter.js'
import { readRecord } from '../install/files.js'
import { detectSession } from './session.js'

interface SkillPrompt {
  skill: string
  args: string
  command: string
}

export type SkillInvoker = (skill: string, args: string) => SkillPrompt

const forClient =
  (adapter: ClientAdapter): SkillInvoker =>
  (skill, args) => ({ skill, args, command: adapter.invoke(skill, args) })

export const defaultSkillInvoker = forClient(DEFAULT_ADAPTER)

/** How somebody gets a repository ready from where they are: the skill in a client, wl in a terminal. */
export const setupPrompt = (env: NodeJS.ProcessEnv, root: string | null) =>
  detectSession(env) ? skillInvoker(env, root)('wl-setup', '').command.trim() : 'wl setup'

/**
 * How to write a skill for whoever reads it, because each client has its own way. When it is not
 * known which client that is, it is the usual one.
 */
export function skillInvoker(
  env: NodeJS.ProcessEnv,
  root: string | null,
  target?: ClientAdapter,
): SkillInvoker {
  if (target) return forClient(target)
  const session = detectSession(env)
  const active = session ? ADAPTERS[session.client] : undefined
  if (active) return forClient(active)
  const context: AdapterContext = { env, root, home: env.HOME || homedir() }
  const installed = Object.values(ADAPTERS).filter(
    (adapter) =>
      readRecord(adapter.skillsDir('user', context))?.client === adapter.id ||
      (root && readRecord(adapter.skillsDir('project', context))?.client === adapter.id),
  )
  const [only] = installed
  return installed.length === 1 && only ? forClient(only) : defaultSkillInvoker
}
