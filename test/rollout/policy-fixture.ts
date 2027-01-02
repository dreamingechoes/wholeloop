// A released change whose rollout a policy follows, with a stand-in of the flag service that keeps its
// percentage in a file. Each pass is a real pass of the factory, some hours after the last one.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { listRuns } from '../../src/state/runs.js'
import { SLUG } from '../helpers/flow.js'
import { repeatFixture } from '../helpers/temp.js'
import { plan, prepareFixture } from './fixture.js'

export const STEPS = plan.replace(
  '| 25% | always | Errors are low — checked by metric "errors" at most 5% | none |',
  [
    '| 10% | always | Errors are low — checked by metric "errors" at most 5% | none |',
    '| 50% | 10% exit met | Errors are low — checked by metric "errors" at most 5% | none |',
  ].join('\n'),
)
const HOUR = 60 * 60_000
/** Changes the flag as a service would, and keeps what it was asked. */
export const CHANGE =
  'echo "{flag} {percent}" >> "$TEMPLATE_RAN"; printf "%s%%" "{percent}" > "$EXPOSURE_FILE"'

const ok = async (result: Promise<{ code: number; out: string; err: string }>) => {
  const { code, out, err } = await result
  if (code !== 0) throw new Error(`${code} ${err} ${out}`)
  return out
}

async function released(spec: string) {
  const f = await prepareFixture('command', spec)
  await ok(f.invoke(['build', 'finish', SLUG]))
  await ok(f.invoke(['pr', SLUG]))
  f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
  await ok(f.invoke(['release', SLUG]))
  // The build of the fixture used the checkout of the person, and a factory never does.
  await ok(f.invoke(['config', 'set', 'worktrees', 'on']))
  const sent = join(f.temp, 'sent')
  const bind = (point: string, command: string, ...rest: string[]) =>
    ok(f.invoke(['config', 'bind', point, 'command', command, ...rest, '--user']))
  await bind('flag.checkout', 'cat "$EXPOSURE_FILE"', '--change', CHANGE)
  await bind('tasks.queue', 'echo "[]"')
  await ok(f.invoke(['config', 'set', 'queue-authors', 'anyone', '--user']))
  await bind('notify.person', `echo "$WHOLELOOP_NOTIFY_TEXT" >> "${sent}"`)
  return { ...f, sentFile: sent }
}

export function followed(spec = STEPS) {
  const prepared = repeatFixture(
    () => released(spec),
    ({ repo, remote, temp, store, gh }) => [repo, remote, temp, store, gh.bin],
  )
  return async (limit = 100, flag = 'checkout') => {
    const f = await prepared()
    let now = Date.now()
    const clock = { clock: { now: () => now, async sleep() {} } }
    const lines = (path: string) => {
      try {
        return readFileSync(path, 'utf8').trim().split('\n')
      } catch {
        return []
      }
    }
    const grant = (percent = limit) =>
      ok(
        f.invoke([
          ...[
            'policy',
            'grant',
            '--without-walls',
            '--until',
            'exposed',
            '--points',
            'release,expose',
          ],
          ...['--expose', `${flag}=${percent}`, '--expires', '30'],
        ]),
      )
    const own = {
      ...f,
      grant,
      bind: (point: string, command: string, ...rest: string[]) =>
        ok(f.invoke(['config', 'bind', point, 'command', command, ...rest, '--user'])),
      run: () => {
        const [run] = listRuns(f.store, { repo: f.repo }).filter(({ slug }) => slug === SLUG)
        if (!run?.rollout) throw new Error('There is no rollout.')
        return { ...run, rollout: run.rollout }
      },
      exposed: () => readFileSync(f.exposureFile, 'utf8'),
      errors: (text: string) => writeFileSync(f.errorFile, text),
      /** Somebody or something moves the flag outside of the policy. */
      expose: (text: string) => writeFileSync(f.exposureFile, text),
      /** What the command of the flag was asked for. */
      asked: () => lines(f.touched),
      /** What the person was told. */
      told: () => lines(f.sentFile),
      /** The person says that the factory goes on. */
      start: () => f.invoke(['factory', 'start'], {}, clock),
      async pass(hours = 1, env: NodeJS.ProcessEnv = {}) {
        now += hours * HOUR
        const { code, out, err } = await f.invoke(['factory', '--json'], env, clock)
        if (!out.startsWith('{') || out.includes('wholeloop/error@'))
          throw new Error(`${code} ${err} ${out}`)
        return JSON.parse(out)
      },
    }
    await grant()
    return own
  }
}
