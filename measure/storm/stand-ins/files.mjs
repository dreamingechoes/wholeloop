// What the stand-ins of a storm share (#797): the folder where they keep what they know, and the faults that
// wait there. Each fault is a file, and taking it is one rename, so it happens once whoever asks first.
import { appendFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const folder = process.env.WL_STORM ?? '.'
export const at = (name) => join(folder, name)
export const read = (name) => JSON.parse(readFileSync(at(name), 'utf8'))
/** All of it or nothing, because another stand-in can read it at the same time. */
export function write(name, value) {
  writeFileSync(at(`${name}.${process.pid}`), JSON.stringify(value))
  renameSync(at(`${name}.${process.pid}`), at(name))
}
export function fault(name) {
  try {
    renameSync(at(`fault-${name}`), at(`done-${name}`))
    return true
  } catch {
    return false
  }
}
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** The branches and the files of a storm end in the number of their task. */
export const taskIn = (text) => Number(/-(\d+)$/.exec(text ?? '')?.[1])

/** Whether the policy goes on and the task is still asked for, which no record of wl says here. */
export function allowed(task) {
  const { policy } = read('board.json')
  return policy && read('tasks.json').find(({ id }) => id === String(task))?.state === 'open'
}
export const received = (entry) =>
  appendFileSync(at('received.jsonl'), `${JSON.stringify(entry)}\n`)

/** Ends the factory as a full memory would. The one who asks for it goes on, as its children do. */
export function endFactory() {
  process.kill(Number(readFileSync(at('factory.pid'), 'utf8')), 'SIGKILL')
}
