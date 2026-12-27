// The recordings are drawn from what a terminal printed. These tests read the drawing back, because an image
// that says something else than wl would be worse than none.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { paces, screens, terminalSvg } from '../../scripts/recording.mjs'

const RED = '\x1b[31m'
const PLAIN = '\x1b[39m'
const pieces = [
  { at: 0, text: '$ wl check\r\n' },
  { at: 10, text: 'Running test' },
  { at: 20, text: `\r\x1b[J${RED}✗ test${PLAIN}  0.3s <1 & 2>\r\n` },
  { at: 30, text: 'Again? [Enter] ' },
  { at: 40, text: '\r\n✓ test\r\n' },
]
const draw = (lines = 20) =>
  terminalSvg({ title: 'wl check', says: 'A check.', pieces, columns: 40, lines, seconds: 10 })

describe('a recording', () => {
  it('has what the screen had at the end, without what was erased', () => {
    const rows = screens(pieces).at(-1)?.rows ?? []
    expect(rows.map((runs) => runs.map(({ text, name }) => `${name}:${text}`))).toEqual([
      [':$ wl check'],
      ['wrong:✗ test', ':0.3s <1 & 2>'],
      [':Again? [Enter]'],
      [':✓ test'],
      [],
    ])
  })

  it('lasts what it was told, and gives more time to what has more words', () => {
    const times = paces(screens(pieces), 10)
    expect(times.reduce((sum, time) => sum + time, 0)).toBeCloseTo(10, 1)
    expect(times[3]).toBeGreaterThanOrEqual(times[1] ?? 0)
  })

  it('is drawn with its characters safe and its colours', () => {
    const image = draw()
    expect(image).toContain('class="wrong">✗ test</tspan>')
    expect(image).toContain('0.3s &lt;1 &amp; 2&gt;')
    expect(image).toContain('prefers-reduced-motion')
  })

  it('moves up when it has more lines than the image', () => {
    expect(draw()).toContain('translateY(-0px)')
    expect(draw(2)).toContain('#all{transform:translateY(-46px)')
  })
})

describe('the recording of wl tour', () => {
  const image = readFileSync('docs/images/tour.svg', 'utf8')
  it('says what the tour says today', () => {
    for (const said of [
      'Done, all tests pass.',
      'Nothing was committed.',
      'In your own repository:',
    ])
      expect(image, 'Run npm run record -- tour.').toContain(said)
  })
  it('is shorter than half a minute', () =>
    expect(Number(/animation:([\d.]+)s/.exec(image)?.[1])).toBeLessThan(30))
})
