// Every version that was published left the records of an invented person. The current one opens them, says
// the same of them and goes on with what was open (#785).
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { tempDir } from '../helpers/temp.js'
import { ASKED, unpack } from './keep.js'
import { filesOf, keptVersions, readKept } from './kept.js'
import { computer, type Opened, PROJECTS, type Project, project } from './person.js'
import { GRANTS } from './write.js'

/** Whoever reads the answer of an earlier version finds the same fields in the one of this. */
function lost(before: unknown, now: unknown, at = ''): string[] {
  if (Array.isArray(before))
    return Array.isArray(now)
      ? before.flatMap((one, index) => lost(one, now[index], `${at}[${index}]`))
      : [`${at} is not a list`]
  if (before && typeof before === 'object')
    return now && typeof now === 'object'
      ? Object.entries(before).flatMap(([name, value]) =>
          name in now
            ? lost(value, (now as Record<string, unknown>)[name], `${at}.${name}`)
            : [`${at}.${name} is missing`],
        )
      : [`${at} is not an object`]
  return typeof before === typeof now ? [] : [`${at} is ${typeof now}, and it was ${typeof before}`]
}

/** What a policy allows now and did not before: another value in a field, or a field that it did not have. */
function wider(before: unknown, now: unknown, at = 'policy'): string[] {
  if (before && typeof before === 'object' && now && typeof now === 'object') {
    const [old, own] = [before, now] as Record<string, unknown>[]
    return Object.keys({ ...old, ...own }).flatMap((name) =>
      wider(old?.[name], own?.[name], `${at}.${name}`),
    )
  }
  // A field of a later version can only say that it does not allow something.
  if (before === undefined) return now === false || now === null ? [] : [`${at} is new`]
  return before === now ? [] : [`${at} is ${now}, and it was ${before}`]
}

const json = (text: string) => JSON.parse(text) as Record<string, unknown>
const policyOf = (answer: Record<string, unknown>) => answer.policy

const HOUR = 60
/** The policy of one day has ended, and the ones of thirty have not. */
const LATER = 96 * HOUR
/**
 * The computer of the person as a version left it, with the wl of today and this time after they began. The
 * records are always of all of them, and only these have their folder, because each one takes its time.
 */
async function opened(version: string, minutes: number, names: readonly Project[] = PROJECTS) {
  const kept = readKept(version)
  const folder = tempDir()
  const own = computer(folder, resolve('dist', 'wl.mjs'))
  own.wait(minutes)
  const projects = {} as Record<Project, Opened>
  for (const name of names) projects[name] = project(folder, name, own)
  const here = unpack(kept, folder, names)
  const before = (name: Project, what: keyof typeof ASKED) =>
    json(here(kept.get(`answers/${name}/${what}.json`) ?? ''))
  const now = async (name: Project, what: keyof typeof ASKED) =>
    json(await projects[name].ask(ASKED[what]))
  return { folder, own, projects, before, now }
}

/** How many times the code host was asked for something, as its stand-in wrote it down. */
const asked = ({ bin }: Opened, what: RegExp) =>
  readFileSync(join(bin, 'received.jsonl'), 'utf8')
    .split('\n')
    .filter((line) => what.test(line)).length

describe.concurrent.each(keptVersions())('the records of %s', (version) => {
  it('are read, and a script finds what it read before', async () => {
    const { before, now } = await opened(version, 25 * HOUR)
    // Each project reads only its own, so they are asked at the same time.
    const found = await Promise.all(
      PROJECTS.map(async (name) => {
        const problems: string[] = []
        for (const what of Object.keys(ASKED) as (keyof typeof ASKED)[]) {
          const [was, is] = [before(name, what), await now(name, what)]
          problems.push(...lost(was, is).map((one) => `${name} ${what}: ${one}`))
          if (what === 'policy') problems.push(...wider(policyOf(was), policyOf(is)))
        }
        return problems
      }),
    )
    expect(found.flat()).toEqual([])
  })

  it('let the person go on with what waited for them', async () => {
    const { projects } = await opened(version, LATER, ['open', 'waiting', 'interrupted'])
    const { open, waiting, interrupted } = projects
    await open.person('pr', open.slug, '--ready', '--no-wait')
    expect(open.invented.pull()).toMatchObject({ isDraft: false })
    await waiting.person('plan', 'approve', waiting.slug)
    await waiting.person('build', 'start', waiting.slug)
    // The turn that was cut counts all that it had, so the person gives more. Then its own line says how to go on.
    const more = [
      ...['--tokens', '30000,90000', '--hours', '1,8', '--runs', '4', '--review', 'angles'],
      // Before this option there were none, so a policy from then starts nothing until the person gives another.
      '--without-walls',
    ]
    await interrupted.person('policy', 'grant', '--points', 'spec,result', ...more)
    interrupted.change()
    await interrupted.person('run', interrupted.slug)
    for (let looks = 0; looks < 2; looks += 1) await interrupted.look()
    expect(asked(interrupted, /"create"/)).toBe(1)
    expect(interrupted.invented.pull()).toMatchObject({ isDraft: true })
  })

  it('let the factory go on, and it does nothing outside twice', async () => {
    const { before, projects } = await opened(version, LATER, ['unrecorded', 'expired', 'merging'])
    const { unrecorded, expired, merging } = projects
    const without = asked(expired, /./)
    const look = async ({ look }: Opened, times: number) => {
      for (let looks = 0; looks < times; looks += 1) await look()
    }
    for (const name of ['unrecorded', 'merging'] as const) {
      const policy = policyOf(before(name, 'policy')) as { isolated?: true; withoutWalls?: true }
      if (policy.isolated || policy.withoutWalls) continue
      // A policy from before walls were needed (#790) starts nothing until the person gives another.
      const made = asked(projects[name], /./)
      await look(projects[name], 1)
      expect(asked(projects[name], /./)).toBe(made)
      await projects[name].person('policy', 'grant', ...GRANTS[name])
    }
    // They are in turn, because they share the clock of their computer.
    await look(unrecorded, 3)
    await look(expired, 1)
    await look(merging, 6)
    expect(asked(unrecorded, /"create"/)).toBe(1)
    expect(unrecorded.invented.pull()).toMatchObject({ isDraft: true })
    expect(asked(expired, /./)).toBe(without)
    expect(asked(merging, /"merge"/)).toBe(1)
    expect(await merging.ask(['policy', 'show'])).toContain('Merged by the policy today: 1 of 1.')
  })

  it('would show that one was lost, or that a policy allows more', async () => {
    const { own, before, now } = await opened(version, 25 * HOUR, ['waiting', 'expired'])
    const runs = join(own.store, 'runs')
    const file = filesOf(runs).find((name) => name.startsWith('waiting-titles')) ?? ''
    writeFileSync(join(runs, file), '')
    expect(lost(before('waiting', 'status'), await now('waiting', 'status'))).not.toEqual([])
    const grants = filesOf(own.store).filter((name) => /polic/.test(name) && /json$/.test(name))
    for (const name of grants) {
      const path = join(own.store, name)
      const text = readFileSync(path, 'utf8')
      writeFileSync(path, text.replace(/"points":\s*\[\s*"spec"\s*\]/, '"points":["spec","result"]'))
    }
    expect(
      wider(policyOf(before('expired', 'policy')), policyOf(await now('expired', 'policy'))),
    ).not.toEqual([])
  })
})
