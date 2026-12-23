// Adapters declare their test paths and environment in the fixture, keeping the suite generic.
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join, relative, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ADAPTERS } from '../../adapters/index.js'
import type { ClientAdapter, Scope } from '../../src/install/adapter.js'
import { memoryIo } from './io.js'
import { FILES, readyTools, withOrigin } from './own-folder.js'
import { tempDir, tempRepo } from './temp.js'

interface Manifest {
  env: Record<string, string>
  sessionEnv: Record<string, string>
  sessionId: string
  paths: Record<Scope, { skills: string; settings: string }>
  records?: Record<string, string | { sqlite: string }>
}

export function adapterFixture(adapter: ClientAdapter, inSession = true) {
  const folder = join('test', 'fixtures', 'adapters', adapter.id)
  const fixture = (name: string) => {
    const file = join(folder, name)
    try {
      return readFileSync(file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      throw new Error(`Missing adapter fixture ${file}. Add it before registering ${adapter.id}.`)
    }
  }
  const manifest: Manifest = JSON.parse(fixture('fixture.json'))
  if (adapter.readSession && !Object.keys(manifest.records ?? {}).length)
    throw new Error(`Map the native session records in ${folder}/fixture.json.`)
  const withRule = fixture('with-rule.txt')
  const withoutRule = fixture('without-rule.txt')
  const home = tempDir('wl-adapter-home-')
  const root = tempRepo(FILES)
  withOrigin(root)
  const bin = tempDir('wl-adapter-bin-')
  writeFileSync(join(bin, 'wl'), '#!/bin/sh\n', { mode: 0o755 })
  readyTools(bin, Object.keys(ADAPTERS))
  const substitute = (value: string) =>
    value
      .replaceAll('<home>', home)
      .replaceAll('<repo>', root)
      .replaceAll('<repo-key>', root.replace(/[^a-zA-Z0-9]/g, '-'))
  const env: NodeJS.ProcessEnv = {
    ...Object.fromEntries(
      Object.entries(manifest.env).map(([name, value]) => [name, substitute(value)]),
    ),
    ...(inSession ? manifest.sessionEnv : {}),
    HOME: home,
    WHOLELOOP_HOME: join(home, 'store'),
    PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
  }
  const context = { home, root, env }
  const recordFiles: string[] = []
  for (const [source, target] of Object.entries(manifest.records ?? {})) {
    const file = join(home, substitute(typeof target === 'string' ? target : target.sqlite))
    recordFiles.push(file)
    const path = relative(home, file)
    if (path === '..' || path.startsWith(`..${sep}`))
      throw new Error(`Fixture ${source} leaves the temporary home.`)
    mkdirSync(dirname(file), { recursive: true })
    const content = substitute(fixture(source))
    if (typeof target === 'string') writeFileSync(file, content)
    else {
      const database = new DatabaseSync(file)
      try {
        database.exec(content)
      } finally {
        database.close()
      }
    }
    const written = new Date('2026-12-01T10:00:10Z')
    utimesSync(file, written, written)
  }
  const paths = (scope: Scope) => ({
    skills: substitute(manifest.paths[scope].skills),
    settings: substitute(manifest.paths[scope].settings),
  })
  return {
    context,
    paths,
    withRule,
    withoutRule,
    env,
    sessionEnv: manifest.sessionEnv,
    root,
    sessionId: manifest.sessionId,
    recordFiles,
    io: () => memoryIo(root, env),
  }
}
