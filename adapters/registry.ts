// A command sees only the adapters declared by its person, including concurrent in-process calls.
import { AsyncLocalStorage } from 'node:async_hooks'
import type { ClientAdapter } from '../src/install/adapter.js'

export interface ClientModuleReport {
  id: string
  source: string
  loaded: boolean
  findings: { name: string; ok: boolean; detail: string }[]
}

export interface ClientModules {
  adapters: Record<string, ClientAdapter>
  reports: ClientModuleReport[]
}

const current = new AsyncLocalStorage<ClientModules>()

/** What happened when the modules of the person were loaded, for whoever has to tell it. */
export const clientModules = () => current.getStore()?.reports ?? []

/** Run something with these modules in the list of clients. Outside of it they are not there. */
export const withClientModules = <T>(modules: ClientModules, run: () => T): T =>
  current.run(modules, run)

/** Keep the registry's existing lookup and enumeration semantics within the command scope. */
export function adapterRegistry(bundled: Readonly<Record<string, ClientAdapter>>) {
  const available = () => {
    const extra = current.getStore()?.adapters
    return extra && Object.keys(extra).length ? { ...bundled, ...extra } : bundled
  }
  return new Proxy(bundled, {
    get: (_target, key) => Reflect.get(available(), key),
    ownKeys: () => Reflect.ownKeys(available()),
    getOwnPropertyDescriptor: (_target, key) => Object.getOwnPropertyDescriptor(available(), key),
  })
}
