// A build about to start, whose client is refused the commands a case names.
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { SPEC } from '../helpers/flow.js'
import { repeatFixture, run } from '../helpers/temp.js'
import { fixture, idea } from './headless-fixture.js'

export const refused = (...commands: string[]) => ({
  WHOLELOOP_TEST_RUN_LOOKS: JSON.stringify(commands),
})
const grant = (until: string) => [
  'policy',
  'grant',
  '--without-walls',
  '--until',
  until,
  '--hours',
  '1',
]
export const turnsIn = (log: string) =>
  readFileSync(log, 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('{"step"'))
    .map((line) => JSON.parse(line) as { step: string; config: string; prompt: string })

/** The project says how its app starts, committed as wl needs its settings. */
export async function startsWith(f: Awaited<ReturnType<typeof fixture>>, app: string) {
  await f.invoke(['config', 'set', 'app-start', app])
  run(f.root, 'git', ['commit', '--quiet', '--all', '-m', 'chore: say how the app starts'])
  run(f.root, 'git', ['push', '--quiet', 'origin', 'main'])
}

const seeds = new Map<string, () => Promise<Awaited<ReturnType<typeof prepare>>>>()
async function prepare(spec: string, app?: string) {
  const f = await fixture()
  if (app) await startsWith(f, app)
  await f.invoke(grant('planned'))
  const { slug } = (await f.invoke(idea, { WHOLELOOP_TEST_RUN_SPEC: spec })).result
  await f.invoke(['run', slug, '--reply', 'I approve the spec as written.'])
  await f.invoke(grant('built'))
  return { ...f, slug, build: (env: NodeJS.ProcessEnv) => f.invoke(['run', slug], env) }
}

/**
 * A run with its spec approved, so the next turn is the first of its build. The plan is written once
 * for each spec and app: what the client does before the build is not what these cases are about.
 */
export function approved(spec = SPEC, app?: string) {
  const key = JSON.stringify([spec, app])
  let seed = seeds.get(key)
  if (!seed) {
    seed = repeatFixture(
      () => prepare(spec, app),
      ({ root, remote, store, log, gh }) => [root, remote, store, dirname(log), gh.bin],
    )
    seeds.set(key, seed)
  }
  return seed()
}
