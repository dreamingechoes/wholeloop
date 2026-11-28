// Commands receive their environment explicitly, so tests can run them without touching the real
// process, terminal or working directory.
export interface Io {
  cwd: string
  env: NodeJS.ProcessEnv
  out(text: string): void
  err(text: string): void
}

export function processIo(): Io {
  return {
    cwd: process.cwd(),
    env: process.env,
    out: (text) => process.stdout.write(text.endsWith('\n') ? text : `${text}\n`),
    err: (text) => process.stderr.write(text.endsWith('\n') ? text : `${text}\n`),
  }
}
