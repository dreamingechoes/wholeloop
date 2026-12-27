// How a wl command reaches the records from an environment that does not have them (#609). It leaves each
// call as files in a folder that only its turn has, and the process that started the turn runs it, with
// the rules that any headless step has. The folder says whose call it is, so a turn cannot say it.
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, sep } from 'node:path'
import { EXIT } from '../shared/errors.js'

/** What a turn asks for, as its environment wrote it. Nothing in it is trusted. */
export interface Call {
  args: string[]
  cwd: string
  session: string | undefined
}
export interface Answer {
  code: number
  out: string
  err: string
}

const EVERY_MS = 25
const LONGEST = 256 * 1024

/**
 * The wl of the environment. Plain sh, so an image needs nothing for it. A name that starts with a dot is
 * still being written.
 */
const shim = (calls: string, session: string) => `#!/bin/sh
box='${calls.replaceAll("'", "'\\''")}'
id="$$-$(date +%s)"
mkdir "$box/.$id" || exit 4
printf '%s\\0' "$@" > "$box/.$id/args"
printf '%s' "$PWD" > "$box/.$id/cwd"
printf '%s' "\${${session}:-}" > "$box/.$id/session"
mv "$box/.$id" "$box/$id.call" || exit 4
until [ -e "$box/$id.answer" ]; do sleep 0.05 2>/dev/null || sleep 1; done
cat "$box/$id.answer/out"
cat "$box/$id.answer/err" >&2
code=$(cat "$box/$id.answer/code")
rm -rf "$box/$id.answer"
exit "$code"
`

/** Prepare the folder of the calls of one turn, with a `wl` that only leaves them there. */
export function openCalls(calls: string, session: string) {
  mkdirSync(join(calls, 'bin'), { recursive: true, mode: 0o700 })
  const file = join(calls, 'bin', 'wl')
  writeFileSync(file, shim(calls, session))
  chmodSync(file, 0o755)
}

/** Only plain files, because a link could name any file of this machine. */
function text(folder: string, name: string): string {
  const path = join(folder, name)
  const { size } = lstatSync(path)
  if (!lstatSync(path).isFile() || size > LONGEST) throw new Error('not a call')
  return readFileSync(path, 'utf8')
}

function readCall(folder: string): Call {
  if (!lstatSync(folder).isDirectory()) throw new Error('not a call')
  const args = text(folder, 'args').split('\0').slice(0, -1)
  const session = text(folder, 'session')
  return {
    args,
    cwd: text(folder, 'cwd'),
    session: /^[\w-]{1,200}$/.test(session) ? session : undefined,
  }
}

/** Whether a folder that a call names is the checkout of its turn, or inside it. */
export function inside(work: string, cwd: string): string | undefined {
  try {
    const [own, asked] = [realpathSync(work), realpathSync(cwd)]
    return asked === own || asked.startsWith(own + sep) ? asked : undefined
  } catch {
    return undefined
  }
}

/** Answers the calls of one turn until it ends. Calls sent together are answered together. */
export function answerCalls(calls: string, answer: (call: Call) => Promise<Answer>) {
  const open = new Set<Promise<void>>()
  const one = async (name: string) => {
    const taken = join(calls, `.taken-${name}`)
    renameSync(join(calls, name), taken)
    let answered: Answer
    try {
      answered = await answer(readCall(taken))
    } catch (error) {
      answered = {
        ...{ code: EXIT.unexpected, out: '' },
        err: `wl could not run this call: ${error instanceof Error ? error.message : String(error)}\n`,
      }
    }
    rmSync(taken, { recursive: true, force: true })
    const id = name.slice(0, -'.call'.length)
    const ready = join(calls, `.${id}.ready`)
    mkdirSync(ready)
    writeFileSync(join(ready, 'out'), answered.out)
    writeFileSync(join(ready, 'err'), answered.err)
    writeFileSync(join(ready, 'code'), String(answered.code))
    renameSync(ready, join(calls, `${id}.answer`))
  }
  const look = () => {
    if (!existsSync(calls)) return
    for (const name of readdirSync(calls)) {
      if (!/^[\d-]+\.call$/.test(name)) continue
      const work = one(name).catch(() => {})
      open.add(work)
      void work.finally(() => open.delete(work))
    }
  }
  const timer = setInterval(look, EVERY_MS)
  return {
    /** What was already asked is recorded before the turn counts as ended. */
    async close() {
      clearInterval(timer)
      await Promise.all(open)
    },
  }
}
