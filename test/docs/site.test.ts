// The page of wholeloop (#788) says little and links to the documentation. These tests follow its links and
// run its commands, because whoever reads it has nothing else yet.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SITE } from '../../scripts/front-page.mjs'
import { pageCommands, siteProblems, writeSite } from '../../scripts/site.mjs'
import { readRun } from '../../src/state/store.js'
import { eventually } from '../helpers/crash.js'
import { tempDir } from '../helpers/temp.js'
import * as project from './examples-project.js'
import { alone, atTheSameMoment, enclose, invented, MINUTE, scripted } from './invented.js'

const HTML = readFileSync('site/index.html', 'utf8')
const CSS = readFileSync('site/site.css', 'utf8')
const { name, version } = JSON.parse(readFileSync('package.json', 'utf8'))

atTheSameMoment()

/** Each command of the page, as somebody would use it. */
const RUNS: Record<string, () => Promise<unknown>> = {
  'wl setup': () => invented().wl('wl setup'),
  'wl view': () => invented().wl('wl view'),
  'wl run clear-dates': async () => {
    const f = await scripted(project.FULL_FLOW)
    await enclose(f)
    await f.wl('wl policy grant --until draft')
    await f.wl('wl plan start clear-dates --type fix "Name the month of an invoice"')
    // It stops at the first decision of the person, as the page says.
    await f.wl('wl run clear-dates', 3)
  },
  'wl factory --watch': async () => {
    const f = await alone('invoices-show-month-as-number')
    const watch = f.wl('wl factory --watch')
    const slug = 'invoices-show-month-as-number'
    await eventually(
      () => readRun(f.store, f.work(slug)?.id ?? '').some(({ type }) => type === 'pr.opened'),
      3 * MINUTE,
    )
    await f.wl('wl factory stop')
    await watch
  },
}

describe('the commands of the page', () => {
  const commands = pageCommands(HTML)

  it.each(commands.filter((line) => line.startsWith('wl ')))('runs %s', async (line) => {
    expect(Object.keys(RUNS)).toContain(line)
    await RUNS[line]?.()
  })

  it('installs this package, and names skills that it has', () => {
    const others = commands.filter((line) => !line.startsWith('wl '))
    expect(others).toContain(`npm install --global ${name}`)
    for (const line of others.filter((line) => line.startsWith('/')))
      expect(
        readFileSync(join('skills', line.slice(1).split(' ')[0] ?? '', 'SKILL.md')),
      ).toBeTruthy()
  })

  it('finds one that does not exist', async () => {
    const [line = ''] = pageCommands('<pre><code>wl begin</code></pre><code>wl</code>')
    expect(line).toBe('wl begin')
    await invented().wl(line, 2)
  })
})

describe('the page', () => {
  it('leads only to what exists, asks nothing from another address and runs nothing', () =>
    expect(siteProblems('.', HTML, CSS)).toEqual([]))

  it.each([
    ['a page', `<a href="${SITE}/blob/main/docs/none.md">a</a>`, 'docs/none.md leads nowhere'],
    ['a title', `<a href="${SITE}/blob/main/SECURITY.md#none">a</a>`, '#none leads nowhere'],
    ['a section', '<a href="#none">a</a>', '#none leads nowhere'],
    ['a file', '<img src="none.svg" alt="">', 'none.svg leads nowhere'],
    ['an image', '<img src="https://example.com/a.png" alt="">', 'https://example.com/a.png'],
    ['a font', '<link rel="stylesheet" href="//example.com/a.css">', '//example.com/a.css'],
    ['a style', '<style>@import "https://example.com/a.css";</style>', 'https://example.com/a.css'],
    ['a script', '<script>count()</script>', 'runs something'],
  ])('is refused with %s that is wrong', (_, added, problem) =>
    expect(siteProblems('.', HTML + added, CSS)).toEqual([expect.stringContaining(problem)]),
  )

  it('is put together with the version, its example and the documentation of its tag', () => {
    const to = tempDir()
    writeSite(process.cwd(), to, `v${version}`)
    const page = readFileSync(join(to, 'index.html'), 'utf8')
    expect(page).toContain(`This is version ${version}`)
    expect(page).toContain(`${SITE}/blob/v${version}/docs/getting-started.md`)
    expect(page).not.toMatch(/blob\/main|\.\.\/|<!-- version/)
    for (const file of ['view.svg', 'icon.svg', 'site.css', 'example.html'])
      expect(readFileSync(join(to, file), 'utf8').length, file).toBeGreaterThan(200)
    expect(() => writeSite(process.cwd(), tempDir(), 'v0.0.1')).toThrow(
      'Use the tag of this version',
    )
  })
})
