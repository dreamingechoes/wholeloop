// Everything that wl starts with the code of a change is written down before it can do anything (#789), so that
// the next wl can end it when this one is ended suddenly.

import { AsyncLocalStorage } from 'node:async_hooks'
import { type ChildProcessByStdio, spawn } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { findOnPath } from './path-command.js'
import { program } from './program.js'

/** What is known of something before it starts. `mark` is in its environment and in the one of what it starts. */
export interface Starting {
  mark: string
  command: string
  /** The run that it works for, when there is one. */
  run?: string
  /** What removes what it has outside this machine's processes, such as a container. */
  ends?: Ending
}

/** The wrapper of an environment, and the names that it gave to what it started. */
export interface Ending {
  source: string
  directory: string
  run: string
  turn: string
}

/** Who writes down what starts, and what ends with it. */
interface Recorder {
  /** The records that it writes. A wl that works on others is not part of what started it. */
  place: string
  /** Returns what forgets it, and ends what a wl inside it had started. Its whole group has ended then. */
  write(starting: Starting, pid: number): () => Promise<void>
}

/** Every process that wl started has it, with a value that no other one had. */
export const MARK = 'WHOLELOOP_STARTED'

const recorders = new AsyncLocalStorage<Recorder>()
let count = 0

/**
 * Everything that starts inside `act` is written down by this recorder. What starts a process knows nothing of
 * the records, and two commands of one process can have different ones.
 */
export const recordStarted = <T>(recorder: Recorder, act: () => T): T =>
  recorders.run(recorder, act)

const nothing = () => Promise.resolve()

/** It waits for a line, so that nothing of it happens before its process was written down. */
const WAITS = 'read -r go <&3 || exit 125; exec 3<&-; exec "$@"'

/**
 * Start a program that leads a group of its own. With a recorder it only begins once its process was written
 * down, and it never begins when wl ends before that. Call `forget` when nothing of its group goes on.
 */
export function startRecorded(
  name: string,
  args: readonly string[],
  { cwd, env }: { cwd: string; env: NodeJS.ProcessEnv },
  /** Nothing is written down without it, as for a command that only reads. */
  what?: Omit<Starting, 'mark'>,
  /** Also told before it begins, so that whoever writes its start down never does it late. */
  started?: (pid: number) => void,
): { child: ChildProcessByStdio<null, Readable, Readable>; forget: () => Promise<void> } {
  const recorder = recorders.getStore()
  const file = name.includes('/') ? name : findOnPath(name, env)
  // A program that does not exist has to fail as it always did, and not as a shell that did not find it.
  if (!recorder || !what || !file) {
    const child = spawn(name === 'sh' ? program('sh', env) : name, args, {
      ...{ cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] },
    })
    if (child.pid) started?.(child.pid)
    return { child, forget: nothing }
  }
  count += 1
  const mark = `${recorder.place}-${process.pid}-${Date.now().toString(36)}-${count}`
  const child = spawn(program('sh', env), ['-c', WAITS, 'sh', file, ...args], {
    ...{ cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe', 'pipe'] },
    env: { ...env, [MARK]: mark },
  }) as ChildProcessByStdio<null, Readable, Readable>
  const gate = child.stdio[3] as Writable
  // It can end before it reads the line, when somebody ends its group meanwhile.
  gate.on('error', () => {})
  const { command, run, ends } = what
  const starting = { mark, command, ...(run ? { run } : {}), ...(ends ? { ends } : {}) }
  const forget = child.pid ? recorder.write(starting, child.pid) : nothing
  if (child.pid) started?.(child.pid)
  gate.end('go\n')
  return { child, forget }
}
