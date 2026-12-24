// A released change behind a flag, with an error tracker that answers what a test writes.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { changedFiles } from '../../src/shared/git.js'
import { findRun } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { SLUG } from '../helpers/flow.js'
import { repeatFixture } from '../helpers/temp.js'
import { call, decide, fixture as flagged, plan } from '../rollout/fixture.js'

/** Later than any release of a test, and earlier. */
export const NEW = '2099-01-11T10:00:00Z'
export const OLD = '2020-01-11T10:00:00Z'
export const entry = (id: string, count: number, more: object = {}) => ({
  id,
  title: `Error ${id}`,
  count,
  firstSeen: NEW,
  ...more,
})

/** The same change for everybody at once, when it merges. */
export const UNFLAGGED = plan.replace(/\n## Rollout[\s\S]*?(?=\n## Launch)/, '')

type Flagged = Awaited<ReturnType<typeof flagged>>
const invoked = async (f: Flagged, args: string[], env?: NodeJS.ProcessEnv) => {
  const result = await f.invoke(args, env)
  if (result.code) throw new Error(`wl ${args.join(' ')}: ${result.err || result.out}`)
  return result
}
const step = async (f: Flagged, percent: number, decision = 'widen') => {
  await invoked(f, decide(decision, 'As planned.'))
  writeFileSync(f.exposureFile, `${percent}%\n`)
  await invoked(f, [...call, '--applied'])
}

/** Each kind of release is made once, and every case starts from it. */
const releases = new Map<string, () => Promise<Flagged>>()
function release(spec: string, widened: boolean) {
  const key = `${widened} ${spec}`
  const known = releases.get(key)
  if (known) return known
  const made = repeatFixture(
    async () => {
      // A plan of its own, so its folders are not the ones that the rollout tests restore.
      const f = await flagged('command', `${spec}\n`)
      await invoked(f, ['build', 'finish', SLUG])
      await invoked(f, ['pr', SLUG])
      f.merge(readFileSync(join(f.gh.bin, 'body.md'), 'utf8'))
      await invoked(f, ['release', SLUG])
      if (widened) await step(f, 25)
      return f
    },
    ({ repo, remote, temp, store, gh }) => [repo, remote, temp, store, gh.bin],
  )
  releases.set(key, made)
  return made
}

export async function fixture({ widened = true, binding = 'command', spec = plan } = {}) {
  const f = await release(spec, widened && spec !== UNFLAGGED)()
  const answer = join(f.temp, 'tracker.json')
  const bind = (channel: string, ...args: string[]) =>
    f.invoke(['config', 'bind', 'errors.read', channel, ...args])
  const answers = (...errors: object[]) => writeFileSync(answer, JSON.stringify({ errors }))
  const state = () => {
    const found = findRun(f.store, f.repo, SLUG)
    if (!found) throw new Error('no run')
    return found
  }
  answers()
  if (binding === 'command') await bind('command', `cat '${answer}'`)

  const home = join(f.temp, 'client')
  const folder = join(home, 'projects', 'example')
  mkdirSync(folder, { recursive: true })
  let clock = Date.now()
  /** A session of a client, whose own records say what the person answered and which tools ran. */
  const session = { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: 'talk' }
  const add = (line: object) => {
    clock = Math.max(clock, Date.now()) + 1
    const text = JSON.stringify({ ...line, timestamp: new Date(clock).toISOString() })
    appendFileSync(join(folder, 'talk.jsonl'), `${text}\n`)
  }
  add({ type: 'user', message: { content: 'Show me how it goes.' } })
  return {
    ...f,
    answer,
    answers,
    bind,
    done: (args: string[], env?: NodeJS.ProcessEnv) => invoked(f, args, env),
    state,
    step: (percent: number, decision?: string) => step(f, percent, decision),
    session,
    readText: (file: string) => readFileSync(file, 'utf8'),
    touchedFiles: () => changedFiles(f.repo, state().merge?.commit ?? '') ?? [],
    events: () => readRun(f.store, state().id),
    readings: () => readRun(f.store, state().id).filter((event) => event.type === 'errors.read'),
    async says(text = 'Yes.') {
      add({ type: 'user', message: { content: text } })
      // The next command has to come after the answer.
      while (Date.now() <= clock) await new Promise((resolve) => setTimeout(resolve, 1))
    },
    /** Makes the call that wl printed, and keeps its result as the client does. */
    calls(printed: string, result: unknown, failed = false) {
      const [, server, tool, input] =
        /call (\w+)\.(\w+) with (\{.*\}), then run/.exec(printed) ?? []
      if (!input) throw new Error(`No call in: ${printed}`)
      const id = `call-${clock}`
      add({
        type: 'assistant',
        message: {
          content: [
            { type: 'tool_use', name: `mcp__${server}__${tool}`, id, input: JSON.parse(input) },
          ],
        },
      })
      const content = JSON.stringify(result)
      add({
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: failed }] },
      })
      return JSON.parse(input)
    },
  }
}
export { call, decide, SLUG }
