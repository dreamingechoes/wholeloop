// The map of the code is only useful while it is true (#718). Each function that it names has to be in its
// file, and code that writes on the code host has to be in it, so that a new way to reach others is not
// found by surprise.
import { existsSync, globSync, readFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { pathToFileURL } from 'node:url'

const MAP = 'docs/contributing/code.md'
const NAMED = /\[`?([^\]`]+)`?\]\(([^)#\s]+)\)/g
/** What the interface of a host offers to change something, and the push that needs no host. */
const WRITES =
  /\b(?:host|hostFor\([^)]*\))(?:\.plan)?\.(?:create\w*|update\w*|editBody|ready|comment|mergeChange)\(|\['push'/
/** They write on the host of a project that they invented, on the disk of whoever runs them. */
const INVENTED = /^src\/(?:hosts|rehearse|tour)\//

/** What the map says and is no longer so, and what it should say. */
export function mapProblems(root) {
  const read = (file) => readFileSync(join(root, file), 'utf8')
  const linked = new Set()
  const problems = []
  for (const [, name, path] of read(MAP).matchAll(NAMED)) {
    if (/^[a-z]+:/.test(path)) continue
    const file = posix.join(posix.dirname(MAP), path)
    linked.add(file)
    if (!existsSync(join(root, file)))
      problems.push(`${MAP} names ${file}, which is not there.\nNext: say where it is now.`)
    else if (
      /^(?:src|adapters)\/.*\.ts$/.test(file) &&
      !new RegExp(`^(?:export )?(?:async )?(?:function|const|class) ${name}\\b`, 'm').test(
        read(file),
      )
    )
      problems.push(
        `${MAP} says that ${name} is in ${file}, and it is not.\nNext: name what decides it now.`,
      )
  }
  const absent = globSync('src/**/*.ts', { cwd: root })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => !INVENTED.test(file) && !linked.has(file) && WRITES.test(read(file)))
    .sort()
  return [
    ...problems,
    ...absent.map(
      (file) =>
        `${file} writes on the code host, and ${MAP} does not have it.\nNext: add who decides it, and its tests.`,
    ),
  ]
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const problems = mapProblems(dirname(import.meta.dirname))
  if (problems.length) {
    console.log(problems.join('\n'))
    process.exitCode = 1
  }
}
