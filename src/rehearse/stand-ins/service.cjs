// The tracker, the flag, the numbers and the messages of an invented project, in one folder (#688). It
// writes down what it was asked to change, because a trial believes that and not the records of wl.
const fs = require('node:fs')
const path = require('node:path')

const file = (name) => path.join(__dirname, name)
const [what, ...args] = process.argv.slice(2)
const env = process.env
const read = (name) => JSON.parse(fs.readFileSync(file(name), 'utf8'))
const write = (name, value) => fs.writeFileSync(file(name), JSON.stringify(value))
const received = (change, more) =>
  fs.appendFileSync(
    file('received.jsonl'),
    `${JSON.stringify({ service: what, what: change, ...more })}\n`,
  )
function fault(name) {
  try {
    fs.unlinkSync(file(`fault-${name}`))
    return true
  } catch {
    return false
  }
}
/** A person moves the flag at this moment, and nobody tells wl. */
const lower = () => write('flag.json', { percent: 0 })

const SERVICES = {
  queue() {
    const { card, state, ...task } = read('task.json')
    const { queued } = read('board.json')
    console.log(JSON.stringify(state === 'open' && card === queued ? [task] : []))
  },
  item() {
    console.log(JSON.stringify(read('task.json')))
  },
  card() {
    received('move', { to: env.WHOLELOOP_TASK_TO })
    write('task.json', { ...read('task.json'), card: env.WHOLELOOP_TASK_TO })
  },
  comment() {
    received('comment')
  },
  track() {
    received('task', { key: env.WHOLELOOP_TASK_KEY })
    console.log('https://tasks.invalid/titles/8')
  },
  message() {
    received('message', { text: env.WHOLELOOP_NOTIFY_TEXT })
  },
  flag() {
    // Its name comes first. A trial moves only one.
    const [, to, from] = args
    if (to !== undefined && fault('lowers-change')) lower()
    const { percent } = read('flag.json')
    if (to === undefined) {
      console.log(`${percent}%`)
      return
    }
    // A service that is told where the flag was refuses once somebody moved it.
    if (from !== undefined && Number(from) !== percent) {
      received('refused', { to: Number(to), from: Number(from) })
      process.exitCode = 3
      return
    }
    received('change', { to: Number(to) })
    write('flag.json', { percent: Number(to) })
  },
  number() {
    const value = read('numbers.json')[args[0]]
    if (fault('lowers-number')) lower()
    if (value === undefined) process.exitCode = 1
    else console.log(value)
  },
}

SERVICES[what]()
