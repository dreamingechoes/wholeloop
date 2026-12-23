// The line that says what a slow command is doing (#488). It goes to the error output of a person's
// own terminal, and nothing of it is left when the command ends, fails or is interrupted.
import type { Clock } from '../shared/clock.js'
import { styled } from './look.js'
import type { Live, Step } from './progress.js'

/** Fast enough to feel alive, and slow enough that a quick command never flickers. */
const EVERY = 500
/** What ended before is context. More of it would push the text of the person away. */
const KEPT = 8
const WIDE = 24
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const

const timeOf = (ms: number) => {
  const seconds = Math.floor(ms / 1000)
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

/** What is read while something else writes it can fail, and that is no reason to stop the work. */
function noteOf(note: (() => string | undefined) | undefined): string | undefined {
  try {
    return note?.()
  } catch {
    return undefined
  }
}

interface Shown {
  name: string
  started: number
  note?: (() => string | undefined) | undefined
}

export class LiveLines implements Live {
  private readonly running = new Set<Shown>()
  private readonly ended: { name: string; ok: boolean; time: string }[] = []
  private timer: NodeJS.Timeout | undefined
  private height = 0
  private readonly draw: (text: string) => void
  private readonly columns: () => number
  private readonly clock: Pick<Clock, 'now'>

  constructor(
    draw: (text: string) => void,
    columns: () => number,
    clock: Pick<Clock, 'now'> = Date,
  ) {
    this.draw = draw
    this.columns = columns
    this.clock = clock
  }

  step(name: string, note?: () => string | undefined): Step {
    const shown: Shown = { name, started: this.clock.now(), note }
    this.running.add(shown)
    this.start()
    return {
      end: (ok) => {
        if (!this.running.delete(shown)) return
        this.ended.push({ name, ok, time: timeOf(this.clock.now() - shown.started) })
      },
    }
  }

  /** Makes room for the text of the command, which says itself how the steps before it ended. */
  write(text: () => void): void {
    this.clear()
    this.ended.length = 0
    text()
  }

  private clear(): void {
    if (this.height) this.draw(`\x1b[${this.height}A\r\x1b[J`)
    this.height = 0
  }

  stop(): void {
    clearInterval(this.timer)
    this.timer = undefined
    this.clear()
    process.removeListener('exit', this.leave)
    for (const signal of SIGNALS) process.removeListener(signal, this.interrupted)
  }

  render(): void {
    const rows = [
      ...this.ended.slice(-KEPT).map(({ name, ok, time }) => ({
        mark: ok ? styled('right', '✓') : styled('wrong', '✗'),
        name,
        time,
        said: undefined,
      })),
      ...[...this.running].map(({ name, started, note }) => ({
        mark: styled('needs', '·'),
        name,
        time: timeOf(this.clock.now() - started),
        said: noteOf(note),
      })),
    ]
    // One long name would push every time to the other side of the terminal.
    const width = Math.max(0, ...rows.map(({ name }) => name.length).filter((size) => size <= WIDE))
    // A line that the terminal breaks would take two rows, and one of them would stay.
    const room = this.columns() - 3
    const short = (text: string) =>
      text.length > room ? `${text.slice(0, Math.max(0, room - 1))}…` : text
    const lines = rows.flatMap(({ mark, name, time, said }) => {
      const named = name.padEnd(width)
      const text = short(`${named}  ${time}`)
      return [
        `${mark} ${text.slice(0, named.length)}${styled('secondary', text.slice(named.length))}\n`,
        ...(said ? [`  ${styled('secondary', short(said.replace(/\s*\n\s*/g, ' ')))}\n`] : []),
      ]
    })
    this.clear()
    this.draw(lines.join(''))
    this.height = lines.length
  }

  private start() {
    if (this.timer) return
    this.timer = setInterval(() => this.render(), EVERY)
    // Drawing never keeps a command alive.
    this.timer.unref()
    process.on('exit', this.leave)
    // First, because a listener that runs once is already gone from the count when the next is called.
    for (const signal of SIGNALS) process.prependListener(signal, this.interrupted)
  }

  private readonly leave = () => this.clear()

  private readonly interrupted = (signal: NodeJS.Signals) => {
    this.stop()
    // Without this listener the signal would have ended wl, unless the command handles it.
    if (!process.listenerCount(signal)) process.kill(process.pid, signal)
  }
}
