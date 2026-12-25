// A build with a minimum whose corrections change different lines, for the rounds after the first.
import { heard } from '../review/angles-fixture.js'
import { type found, held, more } from './held-fixture.js'

export type Held = Awaited<ReturnType<typeof found>>['f']
/** Twelve lines, so that the first one of the file is no longer next to what changes after them. */
export const LONG = Array.from({ length: 12 }, (_, index) => `// line ${index}`).join('\n')
export const CODE = JSON.stringify([
  { code: LONG },
  { code: '// the last line' },
  { code: '// more' },
])
export const NEXT = { level: 'serious', file: 'titles.js', line: 8, note: 'This line is wrong.' }
export const LATE = {
  level: 'important',
  file: 'titles.js',
  line: 1,
  note: 'The name says nothing.',
}
export const SMALL = { level: 'minor', file: 'titles.js', line: 1, note: 'It could be shorter.' }
export const [YES, NO] = [
  ['confirmed', 'It happens.'],
  ['refuted', 'It is gone.'],
]
/** The one from before is solved, and what this round found is confirmed. */
export const FIRST = { 1: NO }
export const readers = (f: Held, name: string) => heard(f).filter(({ angle }) => angle === name)
export const started = async () => {
  const { f, slug } = await held()
  await f.invoke(['config', 'set', 'review-rounds', '4', '--user'])
  await more(f)
  return { f, slug }
}
