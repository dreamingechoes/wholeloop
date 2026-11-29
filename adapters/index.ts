// The clients wholeloop can install into, by id.
import type { ClientAdapter } from '../src/install/adapter.js'
import { claude } from './claude/adapter.js'

export const ADAPTERS: Readonly<Record<string, ClientAdapter>> = { [claude.id]: claude }
