// A released change of the queue whose numbers a policy reads. Each pass is a real pass of the factory,
// some days after the last one, and the tracker is a file that keeps one task for each key.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { run as cli } from '../../src/cli/run.js'
import { listRuns } from '../../src/state/runs.js'
import { committedBuild, SLUG, SPEC } from '../helpers/flow.js'
import { run as git, repeatFixture, tempDir } from '../helpers/temp.js'

const DAY = 24 * 60 * 60_000
const PR = 'https://github.com/example/fixture/pull/7'
const measured = (
  days: string,
  success: string,
) => `${SPEC}${success && `\n## Success\n${success}\n`}
## Measurement plan
| Metric | Kind | Baseline | Target | Source | Window | Closing rule |
| --- | --- | --- | --- | --- | --- | --- |
| signups | adoption | unverified — before launch | at least 5 | metric.signups | one day | close after a day |
| errors | guardrail | unverified — before launch | at most 5% | metric.errors | one day | close after a day |

Checkpoints: ${days}
`
/** Prints the task of a key, and makes it only the first time. */
export const TRACK = `grep -q "^$WHOLELOOP_TASK_KEY$" "$TRACKED" 2>/dev/null || { echo "$WHOLELOOP_TASK_KEY" >> "$TRACKED"; cat "$WHOLELOOP_TASK_FILE" >> "$TRACKED.text"; }
[ -z "$TRACK_LOST" ] || exit 1
echo "https://tasks.example/T-$(grep -n "^$WHOLELOOP_TASK_KEY$" "$TRACKED" | cut -d: -f1)"`

const done = async (result: Promise<{ code: number; out: string; err: string }>) => {
  const { code, out, err } = await result
  if (code !== 0) throw new Error(`${code} ${err} ${out}`)
  return out
}

export function measuredChange(days = 'D+1', success = '') {
  const prepared = repeatFixture(
    async () => {
      const temp = tempDir()
      const command = (source: string) => ({ channel: 'command', source })
      const f = await committedBuild({
        spec: measured(days, success),
        bindings: {
          'metric.signups': command('cat "$SIGNUPS"'),
          'metric.errors': command('cat "$ERRORS"'),
          'tasks.queue': command('echo "[]"'),
          'tasks.track': command(TRACK),
          'tasks.move': command('echo "$WHOLELOOP_TASK_ID $WHOLELOOP_TASK_TO" >> "$TRACKED.moved"'),
          'notify.person': command('echo "$WHOLELOOP_NOTIFY_TEXT" >> "$TRACKED.told"'),
        },
      })
      const head = git(f.repo, 'git', ['rev-parse', 'HEAD'])
      const mergedAt = new Date().toISOString()
      const files = { SIGNUPS: join(temp, 'signups'), ERRORS: join(temp, 'errors') }
      const env = {
        ...files,
        TRACKED: join(temp, 'tracked'),
        FAKE_GH_VIEW: JSON.stringify({
          ...{ state: 'MERGED', title: 'The change', url: PR, mergedAt },
          mergeCommit: { oid: head },
        }),
      }
      writeFileSync(files.SIGNUPS, '2')
      writeFileSync(files.ERRORS, '1%')
      const invoke = async (args: string[], extra: NodeJS.ProcessEnv = {}, now = Date.now()) => {
        const io = f.io({ ...env, ...extra })
        const code = await cli(args, { ...io, clock: { now: () => now, async sleep() {} } })
        return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
      }
      await done(invoke(['config', 'set', 'queue-authors', 'anyone', '--user']))
      await done(invoke(['pr', SLUG]))
      await done(invoke(['release', SLUG]))
      await done(invoke(['config', 'set', 'worktrees', 'on']))
      await done(invoke(['config', 'set', 'queue-states', 'queued=Ready']))
      const [run] = listRuns(f.store, { repo: f.repo })
      const events = join(f.store, 'runs', run?.id ?? '', 'events.jsonl')
      // The build started from the words of a person. This is the same one, from a task.
      const task = {
        id: '7',
        title: 'Collapse spaces',
        body: 'Type: fix',
        url: 'https://tasks.example/T-0',
      }
      const [first = '', ...rest] = readFileSync(events, 'utf8').split('\n')
      writeFileSync(
        events,
        [JSON.stringify({ ...JSON.parse(first), tracker: task }), ...rest].join('\n'),
      )
      return { ...f, temp, env, files, invoke, events }
    },
    ({ repo, remote, temp, store, gh }) => [repo, remote, temp, store, gh.bin],
  )
  return async (...grant: string[]) => {
    const f = await prepared()
    let now = Date.now()
    const lines = (name = '') => {
      try {
        return readFileSync(`${f.env.TRACKED}${name}`, 'utf8').trim().split('\n')
      } catch {
        return []
      }
    }
    await done(
      f.invoke([
        ...[
          'policy',
          'grant',
          '--without-walls',
          '--until',
          'learned',
          '--points',
          'release,learn',
        ],
        ...['--expires', '30', ...grant],
      ]),
    )
    return {
      ...f,
      say: (args: string[]) => done(f.invoke(args, {}, now)),
      run: () => {
        const run = listRuns(f.store, { repo: f.repo }).find(({ slug }) => slug === SLUG)
        if (!run) throw new Error('There is no run.')
        return run
      },
      signups: (text: string) => writeFileSync(f.files.SIGNUPS, text),
      errors: (text: string) => writeFileSync(f.files.ERRORS, text),
      /** The key of each task that was made, and what they say. */
      tasks: () => lines(),
      text: () => lines('.text').join('\n'),
      moved: () => lines('.moved'),
      told: () => lines('.told'),
      async pass(days = 1.1, env: NodeJS.ProcessEnv = {}) {
        now += days * DAY
        const out = await done(f.invoke(['factory', '--json'], env, now))
        return JSON.parse(out)
      },
    }
  }
}
