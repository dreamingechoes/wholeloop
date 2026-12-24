// Stands in for a tool of the team: answers a query with the three notes that share the most words with it.
import { readFileSync } from 'node:fs'

const words = (text) => new Set(text.toLowerCase().match(/[a-z]{3,}|\d+/g) ?? [])
const query = words(process.env.WHOLELOOP_RESEARCH_QUERY ?? '')
const notes = readFileSync(process.argv[2], 'utf8')
  .split(/^(?=## )/m)
  .map((text) => ({ text, shared: [...words(text)].filter((word) => query.has(word)).length }))
  .filter(({ shared }) => shared)
  .sort((a, b) => b.shared - a.shared)
console.log(
  notes.length
    ? notes
        .slice(0, 3)
        .map(({ text }) => text)
        .join('')
    : 'No note has these words.',
)
if (notes.length > 3) console.log(`${notes.length - 3} more notes share a word with the query.`)
