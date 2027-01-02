// The tracker of a storm (#797): its queue, one task and the messages for the person. Some looks at the queue
// come cut, and a damaged task says something that cannot be read.
import { appendFileSync } from 'node:fs'
import { at, read, write } from './files.mjs'

const SERVICES = {
  queue() {
    const { cut, looks } = read('board.json')
    write('board.json', { ...read('board.json'), looks: looks + 1 })
    const tasks = read('tasks.json').filter(({ state }) => state === 'open')
    const text = JSON.stringify(tasks.map(({ state: _, ...task }) => task))
    // Half an answer, as when the connection closes and the command does not notice.
    process.stdout.write(cut.includes(looks + 1) ? text.slice(0, text.length / 2) : text)
  },
  item() {
    const task = read('tasks.json').find(({ id }) => id === process.env.WHOLELOOP_TASK_ID)
    if (task) process.stdout.write(JSON.stringify(task))
    else process.exitCode = 1
  },
  message() {
    appendFileSync(at('messages.log'), `${process.env.WHOLELOOP_NOTIFY_TEXT}\n`)
  },
}
SERVICES[process.argv[2]]()
