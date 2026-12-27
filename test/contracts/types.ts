// The compiler must reject calls before their payload reaches serialization.
import type { Io } from '../../src/shared/io.js'
import { printJson } from '../../src/shared/output.js'

export function typecheckOutput(io: Io): void {
  printJson(io, 'wholeloop/build-note@1', { run: 'run', slug: 'slug', note: 'why' })
  // @ts-expect-error A schema name must be registered.
  printJson(io, 'wholeloop/unknown@1', {})
  // @ts-expect-error A required field cannot disappear.
  printJson(io, 'wholeloop/build-note@1', { run: 'run', slug: 'slug' })
  // @ts-expect-error A field keeps its type.
  printJson(io, 'wholeloop/build-note@1', { run: 'run', slug: 'slug', note: 42 })
  const extra = { run: 'run', slug: 'slug', note: 'why', debug: true }
  // @ts-expect-error Named payloads cannot add undeclared fields either.
  printJson(io, 'wholeloop/build-note@1', extra)
  const cleanup = { uncommitted: [], debug: true }
  // @ts-expect-error A field within a named object must also be declared.
  printJson(io, 'wholeloop/drop@1', { run: 'run', slug: 'slug', reason: 'why', cleanup })
  const findings = [{ name: 'store', ok: true, detail: 'found', debug: true }]
  // @ts-expect-error Array entries must also match their declared fields.
  printJson(io, 'wholeloop/doctor@1', { ok: true, findings })
}
