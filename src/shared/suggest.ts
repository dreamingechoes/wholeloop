// The name that a person meant when they typed another one, so that a letter does not cost a search
// in the help (#509). It only names it: running a guess could drop or build the wrong thing.

/** Letters to add, remove, change or swap with the next one to turn a word into another. */
function distance(from: string, to: string): number {
  let beforeLast: number[] = []
  let last = Array.from({ length: to.length + 1 }, (_, at) => at)
  for (let row = 1; row <= from.length; row++) {
    const now = [row]
    for (let at = 1; at <= to.length; at++) {
      const changed = from[row - 1] === to[at - 1] ? 0 : 1
      let cost = Math.min(
        (last[at] ?? 0) + 1,
        (now[at - 1] ?? 0) + 1,
        (last[at - 1] ?? 0) + changed,
      )
      if (row > 1 && at > 1 && from[row - 1] === to[at - 2] && from[row - 2] === to[at - 1])
        cost = Math.min(cost, (beforeLast[at - 2] ?? 0) + 1)
      now.push(cost)
    }
    beforeLast = last
    last = now
  }
  return last[to.length] ?? 0
}

/** The closest name, or two that are equally close. None when more are, or when all are far. */
export function closest(word: string, names: Iterable<string>): string[] {
  const near = [...new Set(names)]
    .map((name) => ({ name, away: distance(word.toLowerCase(), name) }))
    // One letter in three: enough for a slip, and too little to turn one short name into another.
    .filter(({ name, away }) => away <= Math.floor(Math.max(word.length, name.length) / 3))
  const least = Math.min(...near.map(({ away }) => away))
  const found = near.filter(({ away }) => away === least).map(({ name }) => name)
  return found.length > 2 ? [] : found
}

/** "Did you mean a or b?", or null when no name is close. */
export function didYouMean(word: string, names: Iterable<string>): string | null {
  const found = closest(word, names)
  return found.length ? `Did you mean ${found.join(' or ')}?` : null
}

/** The forms of a command, or none when it takes something else in their place, such as a slug. */
export function formsOf(usage: readonly string[]): string[] {
  const seconds = usage.map((form) => form.split(' ')[2] ?? '')
  if (seconds.some((second) => second.startsWith('<') || second.startsWith('[<'))) return []
  return seconds.filter((second) => /^[a-z]/.test(second)).flatMap((second) => second.split('|'))
}
