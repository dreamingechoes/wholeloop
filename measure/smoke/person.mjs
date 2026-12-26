// Loaded before wl in a measurement, which has nobody to type (#704). It stands for the terminal of the
// person whose decisions the script takes in its invented project, and it says yes. Only that command gets
// it: what the command starts, such as a client, has its real input again.
import process from 'node:process'

delete process.env.NODE_OPTIONS
const person = {
  isTTY: true,
  on(event, read) {
    if (event === 'data') setImmediate(() => read(Buffer.from('y\n')))
    return this
  },
  off: () => person,
  pause: () => person,
  resume: () => person,
}
Object.defineProperty(process, 'stdin', { value: person })
Object.defineProperty(process.stderr, 'isTTY', { value: true })
