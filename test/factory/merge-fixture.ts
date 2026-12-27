// A factory whose policy merges by itself, with a code host that really moves the main branch of the
// origin. Each case says what the host answers, and passes go one by one.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { QUEUE } from '../../measure/smoke/factory.js'
import { run as cli } from '../../src/cli/run.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir } from '../helpers/temp.js'
import { told } from '../review/angles-fixture.js'
import { granted } from './held-ready-fixture.js'

export const MERGE = ['--until', 'merged', '--points', 'spec,result,ready,merge']
const check = (bucket: string, name = 'test-linux') => ({
  ...{ name, workflow: 'Fixture CI', state: bucket.toUpperCase(), bucket, required: true },
  link: 'https://github.com/example/fixture/actions/runs/1/job/1',
})
const MINUTE = 60_000

export async function merging(queue: (typeof QUEUE)[number][] = [QUEUE[0]], ...policy: string[]) {
  const f = await granted(queue, ...MERGE, ...policy)
  Object.assign(f.env, told({}))
  const file = f.env.WL_SMOKE_FEEDBACK as string
  let answer: Record<string, unknown> = {}
  /** What the code host answers from now on. Each call changes only what it names. */
  const host = (
    given: { checks?: string[]; merging?: Record<string, unknown> } & Record<string, unknown> = {},
  ) => {
    const { checks, merging, ...rest } = given
    answer = {
      ...answer,
      ...rest,
      // Without a required check, a finished list is believed only in the second pass that reads it.
      ...(merging ? { merging: { required: ['test-1'], ...merging } } : {}),
      ...(checks
        ? { nextChecks: checks.map((bucket, index) => check(bucket, `test-${index + 1}`)) }
        : {}),
    }
    writeFileSync(file, JSON.stringify(answer))
  }
  host({ checks: ['pass'], merging: {}, commits: { default: 'success' } })
  let now = Date.now()
  const lines = (path: string) => {
    try {
      return readFileSync(path, 'utf8').trim().split('\n')
    } catch {
      return []
    }
  }
  const run = (item = String(queue[0]?.number)) => f.runFor(item)
  return {
    ...f,
    host,
    run,
    /** One pass of the factory, some minutes after the last one. */
    async pass(minutes = 5, ...args: string[]) {
      now += minutes * MINUTE
      const io = {
        ...memoryIo(f.project, f.env),
        clock: {
          now: () => now,
          async sleep(until: number) {
            now = Math.max(now, until)
          },
        },
      }
      const code = await cli(['factory', '--client', 'opencode', '--json', ...args], io)
      const text = io.stdout.join('\n')
      if (!text.startsWith('{')) throw new Error(`${code} ${io.stderr.join('\n')} ${text}`)
      return JSON.parse(text)
    },
    types: (item?: string) => f.events(run(item).slug).map(({ type }) => type),
    /** Each time that the host was asked for a merge. */
    asked: () => lines(`${f.env.WL_SMOKE_PR}.merges`),
    comments: () => lines(`${f.env.WL_SMOKE_PR}.comments`).join('\n'),
    /** What the last stop of the change told the person. */
    stopped: (item?: string) => run(item).factoryStop?.message ?? '',
    /** Something that happened to a pull request on the host, such as a merge by a person. */
    pull(number: number, given: Record<string, unknown> = {}) {
      const path = join(`${f.env.WL_SMOKE_PR}.items`, `${number}.json`)
      const now = { ...JSON.parse(readFileSync(path, 'utf8')), ...given }
      writeFileSync(path, JSON.stringify(now))
      return now
    },
    /** Somebody else changes a file of the main branch on the host. */
    others(path: string, text: string) {
      const folder = join(tempDir(), 'others')
      f.git('fetch', '--quiet', 'origin')
      f.git('worktree', 'add', '--quiet', '--detach', folder, 'origin/main')
      writeFileSync(join(folder, path), text)
      f.git('-C', folder, 'add', path)
      f.git('-C', folder, 'commit', '--quiet', '-m', `docs: change ${path}`)
      f.git('-C', folder, 'push', '--quiet', 'origin', 'HEAD:refs/heads/main')
      f.git('worktree', 'remove', '--force', folder)
    },
    /** The files of the main branch on the host, which no checkout here has to follow. */
    onMain: (path: string) => {
      f.git('fetch', '--quiet', 'origin')
      return f.git('show', `origin/main:${path}`)
    },
  }
}

/** A change that the policy merged, and the pipeline of main that fails with it. */
export const broken = async (before: 'success' | 'failure', ...policy: string[]) => {
  const f = await merging([QUEUE[0]], ...policy)
  await f.pass()
  await f.pass()
  const commit = f.run().policyMerge?.commit ?? ''
  f.host({ commits: { default: before, [commit]: 'failure' } })
  return { ...f, commit }
}
