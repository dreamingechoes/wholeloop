// Draws what a terminal showed as an image that moves (#717). An SVG is sharp at any width, weighs a few
// kilobytes and needs no tool to make it, which a film of the screen does not give.

const ESCAPE = '\x1b'
/** wl only uses these, each with one meaning: src/shared/style.ts. */
const STARTS = { 1: 'strong', 2: 'dim', 31: 'wrong', 32: 'right', 33: 'needs' }
const COLOURS = { dim: '#a8a8a8', wrong: '#fda4af', right: '#6ee7b7', needs: '#fde047' }

const CHAR = 9
const LINE = 23
const SIDE = 22
const BAR = 44
const FOOT = 16

/** The cells of the screen after each piece of output, for the few movements that wl makes. */
export function screens(pieces) {
  const rows = [[]]
  let row = 0
  let column = 0
  let styles = new Set()
  return pieces.map(({ text, at }) => {
    for (const part of text.split(new RegExp(`(${ESCAPE}\\[[0-9;]*[A-Za-z]|[\\r\\n\\b])`))) {
      const [, codes, end] = new RegExp(`^${ESCAPE}\\[([0-9;]*)([A-Za-z])$`).exec(part) ?? []
      if (part === '\n') {
        row += 1
        rows[row] ??= []
      } else if (part === '\r') column = 0
      else if (part === '\b') column = Math.max(0, column - 1)
      else if (end === 'm')
        for (const code of codes.split(';')) {
          if (STARTS[code]) styles = new Set([...styles, STARTS[code]])
          else if (code === '22')
            styles = new Set([...styles].filter((s) => COLOURS[s] && s !== 'dim'))
          else if (code === '39')
            styles = new Set([...styles].filter((s) => !COLOURS[s] || s === 'dim'))
          else styles = new Set()
        }
      else if (end === 'A') row -= Number(codes || 1)
      else if (end) {
        rows.length = row + 1
        rows[row].length = Math.min(rows[row].length, column)
      } else
        for (const character of part) {
          rows[row][column] = { character, styles }
          column += 1
        }
    }
    return { at, rows: rows.map((cells) => runsOf(cells)) }
  })
}

/** The pieces of a row that look the same, without the spaces that nobody sees. */
function runsOf(cells) {
  const runs = []
  for (let column = 0; column < cells.length; column++) {
    const { character, styles } = cells[column] ?? { character: ' ', styles: new Set() }
    const name = [...styles].sort().join(' ')
    const last = runs.at(-1)
    if (character === ' ') continue
    // One space inside a phrase stays in it, and more of them start another piece at its own column.
    const gap = last ? column - last.column - last.text.length : 0
    if (last && last.name === name && gap < 2) last.text += ' '.repeat(gap) + character
    else runs.push({ column, text: character, name })
  }
  return runs
}

const plain = (runs) => runs.map(({ text }) => text).join(' ')
const words = (text) => text.split(/\s+/).filter(Boolean).length

/**
 * How long each screen stays, in seconds. wl takes less than a person to read, so what happened keeps its
 * order and not its time: each screen waits for whoever reads what is new in it.
 */
export function paces(shown, seconds) {
  const news = shown.map(({ rows }, index) => {
    const before = shown[index - 1]?.rows.map(plain) ?? []
    return words(
      rows
        .map(plain)
        .filter((text, row) => text !== before[row])
        .join(' '),
    )
  })
  const least = 0.5
  const last = 3
  const free = seconds - last - least * shown.length
  const all = news.reduce((sum, count) => sum + count, 0) || 1
  return news.map((count, index) =>
    Number((least + (free * count) / all + (index === shown.length - 1 ? last : 0)).toFixed(2)),
  )
}

const xml = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const percent = (value) => `${Number((value * 100).toFixed(2))}%`

/** @param {{ title: string, says: string, pieces: {text: string, at: number}[], columns: number, lines: number, seconds: number }} recording */
export function terminalSvg({ title, says, pieces, columns, lines, seconds }) {
  const shown = screens(pieces).filter(
    ({ rows }, index, all) =>
      !index || JSON.stringify(rows) !== JSON.stringify(all[index - 1].rows),
  )
  const times = paces(shown, seconds)
  const total = times.reduce((sum, time) => sum + time, 0)
  const starts = times.map((_, index) => times.slice(0, index).reduce((a, b) => a + b, 0) / total)
  const width = columns * CHAR + 2 * SIDE
  const height = BAR + lines * LINE + FOOT

  // What a row says between two moments. Most rows never change once they are there.
  const texts = []
  for (const [index, { rows }] of shown.entries())
    rows.forEach((runs, row) => {
      const key = JSON.stringify(runs)
      const open = texts.find((text) => text.row === row && text.to === undefined)
      if (open?.key === key) return
      if (open) open.to = index
      if (runs.length) texts.push({ row, runs, key, from: index })
    })
  const last = (rows) => rows.findLastIndex((runs) => runs.length)
  const moved = shown.map(({ rows }) => Math.max(0, last(rows) + 1 - lines) * LINE)

  const names = new Map()
  const rules = []
  const visible = ({ from, to }) => {
    if (!from && to === undefined) return ''
    const id = `s${from}${to === undefined ? '' : `-${to}`}`
    if (!names.has(id)) {
      names.set(id, true)
      const frames = [
        from ? `0%{opacity:0}${percent(starts[from])}{opacity:1}` : '0%{opacity:1}',
        to === undefined ? '' : `${percent(starts[to])}{opacity:0}100%{opacity:0}`,
      ]
      rules.push(`@keyframes ${id}{${frames.join('')}}`)
      // Without movement, the image is the end of the session.
      rules.push(`.${id}{animation-name:${id}${to === undefined ? '' : ';opacity:0'}}`)
    }
    return ` class="${id}"`
  }
  const body = texts.map((text) => {
    const y = BAR + text.row * LINE + 16
    const spans = text.runs.map(({ column, text: said, name }) => {
      const x = SIDE + column * CHAR
      return `<tspan x="${x}" textLength="${said.length * CHAR}"${name ? ` class="${name}"` : ''}>${xml(said)}</tspan>`
    })
    return `<text y="${y}"${visible(text)}>${spans.join('')}</text>`
  })
  const scroll = moved.map(
    (by, index) => `${percent(starts[index])}{transform:translateY(-${by}px)}`,
  )

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img">
<title>${xml(title)}</title>
<desc>${xml(says)}</desc>
<style>
text{font:15px ui-monospace,SFMono-Regular,Menlo,Consolas,"DejaVu Sans Mono",monospace;fill:#f5f5f5;white-space:pre}
.strong{font-weight:700}
${Object.entries(COLOURS)
  .map(([name, colour]) => `.${name}{fill:${colour}}`)
  .join('\n')}
[class^=s]{animation:${total.toFixed(2)}s step-end infinite}
tspan{animation:none!important}
${rules.join('\n')}
#all{transform:translateY(-${moved.at(-1)}px);animation:all ${total.toFixed(2)}s step-end infinite}
@keyframes all{${scroll.join('')}}
@media(prefers-reduced-motion:reduce){text,#all{animation:none!important}}
</style>
<clipPath id="screen"><rect y="${BAR}" width="${width}" height="${lines * LINE + 4}"/></clipPath>
<rect x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="12" fill="#171717" stroke="#363636"/>
<path d="M.5 34V12.5a12 12 0 0 1 12-12H${width - 12.5}a12 12 0 0 1 12 12V34z" fill="#4e2a8e"/>
<path transform="translate(14 5) scale(.375)" d="M6 17C6 39 11 50.5 20 50.5C33 50.5 42 13.5 32 13.5C22 13.5 31 50.5 44 50.5C53 50.5 58 39 58 17" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"/>
<text x="48" y="23">${xml(title)}</text>
<g clip-path="url(#screen)"><g id="all">
${body.join('\n')}
</g></g>
</svg>
`
}
