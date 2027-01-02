// What acts outside this computer can be cut by a power failure between the act and its record (#798). So each
// act says by what it can be looked for, and a new one without it fails the gate instead of happening twice.
import { globSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const LIST = 'scripts/outside.json'
const HOST =
  /\b(?:host|hostFor\([^)]*\))(?:\.plan)?\.(?:create\w*|update\w*|editBody|ready|comment|mergeChange)\(|\['push'/
const COMMAND = /\brunCommand\(/
/** They act on a project that they invented, on the disk of whoever runs them. */
const INVENTED = /^src\/(?:hosts|rehearse|tour)\//

/** What the list does not say, or says of a file that no longer does it. */
export function outsideProblems(root) {
  const { acts, reads } = JSON.parse(readFileSync(join(root, LIST), 'utf8'))
  const problems = []
  const found = globSync('src/**/*.ts', { cwd: root })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => !INVENTED.test(file))
    .sort()
    .flatMap((file) => {
      const text = readFileSync(join(root, file), 'utf8')
      const host = HOST.test(text)
      return host || COMMAND.test(text) ? [{ file, host }] : []
    })
  for (const { file, host } of found) {
    if (acts[file]) continue
    if (host)
      problems.push(
        `${file} changes something on the code host, and ${LIST} does not say by what it can be looked for.\nNext: add it to acts, and look for it before doing it again.`,
      )
    else if (!reads[file])
      problems.push(
        `${file} runs a command, and ${LIST} does not say what it does.\nNext: add it to reads if nothing outside changes, and to acts if something does.`,
      )
  }
  const files = new Set(found.map(({ file }) => file))
  for (const file of [...Object.keys(acts), ...Object.keys(reads)])
    if (!files.has(file))
      problems.push(`${LIST} names ${file}, which no longer acts.\nNext: take it out.`)
  for (const [file, all] of Object.entries(acts))
    for (const { does, by, looks } of all)
      if (!does?.trim() || !looks?.trim() || (by !== null && !by?.trim()))
        problems.push(
          `${LIST} says of ${file} that it acts, and not by what it can be looked for.\nNext: fill does, by and looks. Without a way, by is null and looks says what happens then.`,
        )
  return problems
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const problems = outsideProblems(dirname(import.meta.dirname))
  if (problems.length) {
    console.log(problems.join('\n'))
    process.exitCode = 1
  }
}
