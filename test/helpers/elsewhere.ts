// The places where nobody can decide something as the person (#704). Each command that records a decision
// goes through them right before the case where the person makes it, so all of its state is real, and
// test/shared/person.test.ts fails when a decision in src has no such case.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect } from 'vitest'
import { projectFolder } from '../../adapters/claude/sessions.js'
import { parentIs, writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import { storedPolicy } from '../../src/policy/policy.js'
import { mainRoot } from '../../src/shared/git.js'
import type { Io } from '../../src/shared/io.js'
import { listRuns } from '../../src/state/runs.js'
import { readRun } from '../../src/state/store.js'
import { type MemoryIo, memoryIo } from './io.js'
import { tempDir } from './temp.js'

/** A `ps` that shows this program as the one that started the command. */
export function startedBy(name: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const bin = tempDir()
  writeExecutable(join(bin, 'ps'), parentIs(name))
  return { PATH: [bin, env.PATH ?? process.env.PATH].join(delimiter) }
}

/** A session where the last word is a question, and nobody has answered it. */
export function silentSession(repo: string): NodeJS.ProcessEnv {
  const home = tempDir()
  const folder = join(home, 'projects', projectFolder(repo))
  mkdirSync(folder, { recursive: true })
  const said = [
    ['user', '2020-01-01T00:00:00.000Z', 'Hello.'],
    ['assistant', new Date().toISOString(), [{ type: 'text', text: 'Is this what you want?' }]],
  ].map(([type, timestamp, content]) =>
    JSON.stringify({ type, timestamp, cwd: repo, message: { role: type, content } }),
  )
  writeFileSync(join(folder, 'silent.jsonl'), `${said.join('\n')}\n`)
  return { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_SESSION_ID: 'silent' }
}

export const REFUSED = {
  'a client that hides its session':
    /^claude started this command and wl cannot read its session, so /,
  nowhere: /^Nobody could be asked here, so /,
  'a session without an answer': /./,
} as const

/** The same command from each place where it cannot be the person's. */
export function elsewhere(io: Pick<Io, 'cwd' | 'env'>): [keyof typeof REFUSED, MemoryIo][] {
  const { confirm: _confirm, ...nobody } = memoryIo(io.cwd, { ...io.env })
  return [
    [
      'a client that hides its session',
      memoryIo(io.cwd, { ...io.env, ...startedBy('claude', io.env) }),
    ],
    ['nowhere', nobody],
    ['a session without an answer', memoryIo(io.cwd, { ...io.env, ...silentSession(io.cwd) })],
  ]
}

const recorded = ({ cwd, env }: Pick<Io, 'cwd' | 'env'>) => {
  const store = env.WHOLELOOP_HOME ?? ''
  const root = mainRoot(cwd) ?? cwd
  // A decision is what no place can leave behind. What a command read or measured can stay.
  const events = listRuns(store).flatMap(({ id }) =>
    readRun(store, id).filter((event) => 'heard' in event || 'replyAt' in event),
  )
  return JSON.stringify([events, storedPolicy(store, root)])
}

/** `decision` names the place in src where it is taken, as `goal/command 2` for its second one. */
export async function refusedElsewhere(
  decision: string,
  args: string[],
  io: Pick<Io, 'cwd' | 'env'>,
): Promise<void> {
  const before = recorded(io)
  for (const [place, there] of elsewhere(io)) {
    const code = await run(args, there)
    const said = [...there.stderr, ...there.stdout].join('\n')
    const about = `${decision}, from ${place}: wl ${args.join(' ')}\n${said}`
    expect(code, about).toBe(3)
    // With --json the refusal is an object, whose message is the same.
    const message = args.includes('--json') ? JSON.parse(said).message : said
    expect(message, about).toMatch(REFUSED[place])
    expect(recorded(io), about).toBe(before)
  }
}

/** Every case of this kind in the tests, by the decision that it names. */
export const casesIn = (files: readonly string[]): Set<string> =>
  new Set(
    files.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/(?:refusedElsewhere\(\s*|decides: )'([^']+)'/g)].map(
        ([, name = '']) => name,
      ),
    ),
  )
