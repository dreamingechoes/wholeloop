// Every command prints either short human text or one JSON object with a versioned schema name.
import type { Io } from './io.js'

export function printJson(io: Io, schema: string, payload: Record<string, unknown>): void {
  io.out(JSON.stringify({ schema, ...payload }, null, 2))
}
