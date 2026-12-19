// The clients wholeloop can install into, by id.
import type { ClientAdapter } from '../src/install/adapter.js'
import { claude } from './claude/adapter.js'
import { codex } from './codex/adapter.js'
import { opencode } from './opencode/adapter.js'
import { adapterRegistry } from './registry.js'

export const DEFAULT_ADAPTER = claude

export const BUNDLED_ADAPTERS: Readonly<Record<string, ClientAdapter>> = {
  [claude.id]: claude,
  [codex.id]: codex,
  [opencode.id]: opencode,
}

export const ADAPTERS = adapterRegistry(BUNDLED_ADAPTERS)
