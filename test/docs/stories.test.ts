// The stories of the documentation, with their commands in the same order (#738). What wl prints in a story
// comes from here, so it cannot promise something that does not happen.
import { closeSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import * as project from './examples-project.js'
import {
  atTheSameMoment,
  bind,
  build,
  expectKept,
  invented,
  linesOf,
  MINUTE,
  merge,
} from './invented.js'

atTheSameMoment()

it('lets a client finish reading the tick it opened while the watch advances', () => {
  const f = invented()
  f.pass(1)
  const before = Date.now()
  const file = join(f.bin, 'now')
  const opened = openSync(file, 'r')
  try {
    f.pass(10)
    expect(Number(readFileSync(opened, 'utf8'))).toBe(before)
    expect(Number(readFileSync(file, 'utf8'))).toBe(before + 10)
  } finally {
    closeSync(opened)
  }
})

describe('the stories', () => {
  it('a first change', async () => {
    const f = invented(project.TITLES)
    await f.wl('wl config add-check test "npm test"')
    await f.wl('wl plan start tidy-titles "Remove the double spaces of a title"')
    f.doc('tidy-titles', 'spec.md', project.TITLE_SPEC)
    await f.wl('wl plan check tidy-titles')
    await f.wl('wl plan approve tidy-titles')
    const save = await build(f, 'tidy-titles', project.TITLE_FIRST)
    await f.wl('wl check --for tidy-titles', 1)
    save(project.TITLE_DONE)
    await f.wl('wl check --for tidy-titles')
    await f.wl('wl build finish tidy-titles')
    await f.wl('wl status tidy-titles')
    await f.wl('wl build commit tidy-titles --message "fix(titles): leave one space between words"')
    await f.wl('wl pr tidy-titles')
    merge(f, 'tidy-titles')
    await f.wl('wl release tidy-titles')
    await f.wl('wl log tidy-titles')
  })

  it('a large idea', async () => {
    const f = invented(project.INVOICES)
    await f.wl('wl frame start confusing-invoices "People do not understand their invoice"')
    f.doc('confusing-invoices', 'problem.md', project.INVOICE_PROBLEM)
    await f.wl('wl frame decide confusing-invoices go --note "Nine questions in a month"')
    await f.wl(
      'wl plan start readable-invoices --type initiative "Everybody understands an invoice"',
    )
    f.doc('readable-invoices', 'initiative.md', project.PRD)
    await f.wl('wl plan check readable-invoices')
    await f.wl('wl plan approve readable-invoices')
    await f.wl('wl status readable-invoices')
    for (const { slug, start, spec, files, message } of project.SLICES) {
      await f.wl(start)
      f.doc(slug, 'spec.md', spec)
      await f.wl(`wl plan check ${slug}`)
      await f.wl(`wl plan approve ${slug}`)
      await build(f, slug, files)
      await f.wl(`wl check --for ${slug}`)
      await f.wl(`wl build finish ${slug}`)
      await f.wl(`wl build commit ${slug} --message "${message}"`)
      await f.wl(`wl pr ${slug}`)
      merge(f, slug)
      await f.wl(`wl release ${slug}`)
    }
    writeFileSync(join(f.bin, 'exposure'), '0')
    await bind(f, 'flag.readable-invoices', `cat ${join(f.bin, 'exposure')}`)
    await f.wl('wl rollout readable-invoices')
    await f.wl('wl rollout readable-invoices --decision widen --note "The team has seen it"')
    writeFileSync(join(f.bin, 'exposure'), '100')
    await f.wl('wl rollout readable-invoices --applied')
    vi.setSystemTime(Date.now() + 31 * 24 * 60 * MINUTE)
    await f.wl('wl learn readable-invoices --metric questions-about-invoices --value 2')
    await f.wl('wl learn readable-invoices --decision keep --note "From nine to two"')
  })
})

it('has what every command of a story prints', () =>
  expectKept('docs/stories/examples.json', linesOf('stories')))
