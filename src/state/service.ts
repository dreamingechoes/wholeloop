// What the factory service leaves for the next process and for the person. The stop of the person has
// a record of its own: in one file, the service could overwrite it between a read and a write.
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { uptime } from 'node:os'
import { dirname } from 'node:path'
import { factoryService } from '../contracts/factory.js'
import type { Value } from '../contracts/schema.js'
import { matches } from '../contracts/validate.js'
import { processState } from '../shared/processes.js'
import { withoutSecrets } from '../shared/secrets.js'
import { readRepositoryState, repositoryStatePath, writeRepositoryState } from './store.js'

export type FactoryService = Value<typeof factoryService>

/** What the service wrote when it last started, or null. Its process may be gone since then. */
export function readService(store: string, root: string): FactoryService | null {
  const record = readRepositoryState(store, 'service', root)
  return matches(factoryService, record) ? (record as FactoryService) : null
}

/** Written by the service itself when it starts and at each pass. */
export const saveService = (store: string, root: string, record: FactoryService) =>
  writeRepositoryState(store, 'service', root, record)

const LARGEST_LOG = 1024 * 1024

/** Where the system writes what the service prints. */
export const serviceLog = (store: string, root: string) =>
  repositoryStatePath(store, 'service', root).replace(/\.json$/, '.log')

/** Nobody sees the output of a service, so what it says is kept, up to two files of one size. */
export function logService(store: string, root: string, env: NodeJS.ProcessEnv, text: string) {
  const file = serviceLog(store, root)
  mkdirSync(dirname(file), { recursive: true })
  if (existsSync(file) && statSync(file).size > LARGEST_LOG) renameSync(file, `${file}.1`)
  appendFileSync(file, `${withoutSecrets(text, env).trimEnd()}\n`)
}

interface Hold {
  held: boolean
  at: string
  /** Everything was ended, so no other command takes work either until the person says so. */
  now?: boolean
}

/** The last word of the person: that the factory stops, or that it goes on. */
export function readHold(store: string, root: string): Hold | null {
  const { held, at, now } = (readRepositoryState(store, 'hold', root) ?? {}) as Partial<Hold>
  return typeof held === 'boolean' && typeof at === 'string'
    ? { held, at, ...(now ? { now } : {}) }
    : null
}

/** Whether the person stopped the service. A restart of the computer does not change it. */
export const saveHold = (store: string, root: string, held: boolean, ended = false) =>
  writeRepositoryState(store, 'hold', root, {
    ...{ held, at: new Date().toISOString() },
    ...(ended ? { now: true } : {}),
  })

/**
 * When this computer started, to know whether something recorded before it can still be running.
 */
export const machineStarted = () => Date.now() - uptime() * 1000

/** Whether the process of the service ended for sure. When nobody can tell, it is not gone. */
export const serviceGone = (service: Pick<FactoryService, 'pid' | 'process'>) =>
  ['gone', 'reused'].includes(processState(service))

/** The record, and whether the process that wrote it is still there. */
export function serviceStanding(store: string, root: string): FactoryService | null {
  const service = readService(store, root)
  return service && service.state !== 'ended' && serviceGone(service)
    ? { ...service, stale: true }
    : service
}

/** What the person needs to know of it. A service that is working says it with its watch. */
export function serviceLines(service: FactoryService | null, held: boolean): string[] {
  if (!service || service.state === 'ended') return []
  if (service.stale)
    return [
      `The factory service is not running: its process ${service.pid} is gone. See wl factory service status.`,
    ]
  if (held && service.state === 'watching')
    return ['The factory service stops once the work in progress ends.']
  return service.message ? [`Factory service: ${service.message}`] : []
}
