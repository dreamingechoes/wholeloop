// A board in a folder and recorded runs, for the cases of a card that follows the work.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from 'vitest'
import { run } from '../../src/cli/run.js'
import { moveCards } from '../../src/factory/move.js'
import { saveFactory } from '../../src/state/factory.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, writeUserConfig } from '../../src/state/store.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

export const STATES =
  'taken=In progress,waiting=Needs you,review=In review,done=Shipped,returned=To do again'

/**
 * A board in a folder: each card is a file with its column. `broken` makes every move fail, `deaf` lets
 * it end well with nothing changed, and `cut` ends wl before it hears the answer.
 */
export function cards() {
  const folder = tempDir()
  const file = (id: string) => join(folder, id)
  writeFileSync(
    file('move.sh'),
    `cd "${folder}" || exit 1
printf '%s|%s|%s|%s\\n' "$WHOLELOOP_TASK_ID" "$WHOLELOOP_TASK_STATE" "$WHOLELOOP_TASK_FROM" "$WHOLELOOP_TASK_TO" >> asked
[ -e broken ] && { echo 'the tracker is down' >&2; exit 1; }
now=$(cat "$WHOLELOOP_TASK_ID" 2>/dev/null)
[ "$now" = "$WHOLELOOP_TASK_FROM" ] || { printf 'it is in %s\\n' "$now"; exit 3; }
[ -e deaf ] || printf '%s' "$WHOLELOOP_TASK_TO" > "$WHOLELOOP_TASK_ID"
[ -e cut ] && { rm cut; kill -9 "$PPID"; }
exit 0
`,
  )
  writeFileSync(
    file('item.sh'),
    `cd "${folder}" || exit 1
echo "$WHOLELOOP_TASK_ID" >> read
[ -e silent ] && exit 1
[ -e gone ] && exit 0
printf '{"id":"%s","title":"%s","state":"open","body":"","url":"%s"' "$WHOLELOOP_TASK_ID" "$(cat title 2>/dev/null || echo Titles)" "$WHOLELOOP_TASK_URL"
[ -e plain ] || printf ',"card":"%s"' "$(cat "$WHOLELOOP_TASK_ID" 2>/dev/null)"
printf '}\\n'
`,
  )
  let read = 0
  return {
    command: `exec sh ${file('move.sh')}`,
    item: `exec sh ${file('item.sh')}`,
    /** Turns one of its ways to fail on, or off. */
    set: (name: string, on = true) =>
      on ? writeFileSync(file(name), '') : rmSync(file(name), { force: true }),
    /** How many times a task was read. */
    reads: () =>
      existsSync(file('read')) ? readFileSync(file('read'), 'utf8').trim().split('\n').length : 0,
    put: (id: string, column: string) => writeFileSync(file(id), column),
    column: (id: string) => readFileSync(file(id), 'utf8'),
    broken: file('broken'),
    /** What it was asked since the last time. */
    asked() {
      const lines = existsSync(file('asked'))
        ? readFileSync(file('asked'), 'utf8').trim().split('\n')
        : []
      const fresh = lines.slice(read)
      read = lines.length
      return fresh
    },
  }
}

/** A repository with recorded runs and no client. */
export async function recorded(settings: Record<string, string> = { 'queue-states': STATES }) {
  const [root, store, board] = [tempRepo(), tempDir(), cards()]
  writeUserConfig(store, settings)
  const io = memoryIo(root, { ...isolatedClientEnv(), WHOLELOOP_HOME: store })
  const notes: string[] = []
  const wl = async (...args: string[]) => {
    const own = memoryIo(root, io.env)
    const code = await run(args, own)
    return { code, out: [...own.stdout, ...own.stderr].join('\n') }
  }
  saveFactory(store, root, { phase: 'running', started: '2027-01-05T08:00:00.000Z' })
  type Event = Parameters<typeof appendEvent>[3]
  const add = (slug: string, event: object) => appendEvent(store, slug, root, event as Event)
  return {
    ...{ add, board, io, notes, root, store, wl, project: root },
    run: (slug: string) => findRun(store, root, slug),
    take: (slug: string, more: object = {}) =>
      add(slug, {
        ...{ type: 'plan.started', slug, workType: 'fix' },
        tracker: { id: '7', title: 'Titles', body: '', url: '' },
        ...more,
      }),
    stop: (slug: string, reason = 'person') =>
      add(slug, { type: 'headless.stopped', stop: { reason, message: 'Why?', next: 'Say.' } }),
    move: (slug?: string) => moveCards({ root, store, io, notes }, slug),
    /** The factory that moves them is at work, or somebody stopped it. */
    phase: (phase: 'running' | 'stopped') =>
      saveFactory(store, root, { phase, started: '2027-01-05T08:00:00.000Z' }),
    card: (slug: string) => findRun(store, root, slug)?.card,
    async grant(command = board.command) {
      await wl('config', 'bind', 'tasks.move', 'command', command, '--user')
      const granted = await wl('policy', 'grant', '--without-walls', '--points', 'spec', '--move')
      expect(granted.code, granted.out).toBe(0)
      return granted.out
    },
  }
}
