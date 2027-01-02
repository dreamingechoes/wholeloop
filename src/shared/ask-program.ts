// Ask a program one thing and end it as soon as it has answered. Some clients only say how their
// connections are while they run, and would go on to a turn that nobody wants to pay for (#525).
import { spawn } from 'node:child_process'
import { endGroup } from './processes.js'

interface Question<T> {
  args: string[]
  cwd: string
  env: NodeJS.ProcessEnv
  /** Written to its input, which then stays open. */
  input?: string
  /** What the output says so far, or undefined while it does not say it yet. */
  read(output: string): T | undefined | Promise<T | undefined>
  /** How long to wait, in milliseconds. */
  limit: number
}

/** Null when the program does not start, ends without an answer or takes too long. */
export function askProgram<T>(program: string, question: Question<T>): Promise<T | null> {
  const { args, cwd, env, input, read, limit } = question
  return new Promise((resolve) => {
    const child = spawn(program, args, {
      cwd,
      env: { ...env, PWD: cwd, INIT_CWD: cwd },
      detached: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    let output = ''
    let over = false
    const end = (answer: T | null) => {
      if (over) return
      over = true
      clearTimeout(timer)
      process.removeListener('exit', kill)
      kill()
      // What it was starting at that moment ends too.
      Promise.resolve(child.pid && endGroup(child.pid)).then(() => resolve(answer))
    }
    // The servers that it started belong to its group, and none of them may stay behind.
    function kill() {
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL')
      } catch {
        // It already ended.
      }
    }
    const timer = setTimeout(() => end(null), limit)
    process.once('exit', kill)
    child.on('error', () => end(null))
    child.stdin.on('error', () => {})
    if (input) child.stdin.write(input)
    let reading = Promise.resolve()
    child.stdout.setEncoding('utf8').on('data', (data: string) => {
      output += data
      reading = reading.then(async () => {
        if (over) return
        const answer = await read(output)
        if (answer !== undefined) end(answer)
      })
      reading.catch(() => end(null))
    })
    child.on('close', () => reading.then(() => end(null)))
  })
}
