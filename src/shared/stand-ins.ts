// The text of the programs that play a service, which the build puts in the binary (#688).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

declare const __WL_STAND_INS__: Record<string, string>

/**
 * The text of a program that plays a service in a trial or in the tour. The build puts it in the
 * binary, so it is empty when the sources run without a build.
 */
export const standIn = (name: string): string => __WL_STAND_INS__[name] ?? ''

/** A program of a folder that is on the PATH, which starts another one with Node.js. */
export function writeProgram(bin: string, name: string, args: readonly string[]): void {
  const words = [process.execPath, ...args].map((word) => `"${word}"`).join(' ')
  writeFileSync(join(bin, name), `#!/bin/sh\nexec ${words} "$@"\n`, { mode: 0o755 })
}
