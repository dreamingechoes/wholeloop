// Later release steps replace their own section so edits to other recorded sections survive.
import { readRunFile, writeRunFile } from '../state/store.js'

/**
 * Write one section of the release notes, or change it when it is there. Without lines it does
 * nothing.
 */
export function writeReleaseSection(
  store: string,
  run: string,
  title: string,
  heading: string,
  lines: string[],
): void {
  if (!lines.length) return
  const notes = readRunFile(store, run, 'release.md') ?? `# ${title}\n`
  const sections = notes.trimEnd().split(/(?=^## )/m)
  const section = `## ${heading}\n`
  const block = `${section}\n${lines.join('\n')}\n\n`
  const index = sections.findIndex((previous) => previous.startsWith(section))
  if (index < 0) sections.push(block)
  else sections[index] = block
  const updated = sections.map((entry) => entry.trimEnd()).join('\n\n')
  writeRunFile(store, run, 'release.md', `${updated}\n`)
}
