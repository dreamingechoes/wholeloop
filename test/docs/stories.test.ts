// The stories of the documentation, with their commands in the same order (#738). What wl prints in a story
// comes from here, so it cannot promise something that does not happen.
import { closeSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { readRun } from '../../src/state/store.js'
import { eventually } from '../helpers/crash.js'
import * as project from './examples-project.js'
import {
  alone,
  atTheSameMoment,
  bind,
  build,
  expectKept,
  invented,
  MINUTE,
  merge,
  scripted,
  shownIn,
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

  it('a change through the full flow', async () => {
    const f = await scripted(project.FULL_FLOW)
    await f.wl('wl config set flow full --user')
    await f.wl('wl flow')
    // The log has the readers in the order in which they end, so here they go one by one.
    await f.wl('wl config set review-parallel 1 --user')
    await f.wl('wl policy grant --until draft --tokens 60000,120000')
    await f.wl('wl plan start name-the-month --type fix "Name the month of an invoice"')
    await f.wl('wl run name-the-month', 3)
    await f.wl('wl plan approve name-the-month')
    f.again('wl run name-the-month')
    await f.wl('wl run name-the-month', 3)
    await f.wl('wl log name-the-month')
    await f.wl('wl build finish name-the-month')
    await f.wl('wl build commit name-the-month --message "fix(dates): name the month"')
    await f.wl('wl pr name-the-month')
  })

  it('a first night of the factory', async () => {
    const f = await alone('invoices-show-month-as-number')
    await f.wl('wl factory next')
    f.write('question', 'Should the month have its whole name?')
    /** Waits for the watch. It sleeps between two looks, so the clock has to move, and only a little. */
    const until = (done: () => boolean) =>
      eventually(() => {
        f.pass(10)
        return done()
      }, 3 * MINUTE)
    const run = () => f.work('invoices-show-month-as-number')
    const watch = f.wl('wl factory --watch --interval 0.0001')
    // It tells the person at the look after the question, and the report says how long it waited.
    await until(() =>
      readRun(f.store, run()?.id ?? '').some(({ type }) => type === 'factory.escalated'),
    )
    await f.wl('wl status invoices-show-month-as-number')
    rmSync(join(f.bin, 'question'))
    await f.wl('wl answer invoices-show-month-as-number "Yes, with its whole name"')
    await until(() => run()?.headless?.stop?.reason === 'endpoint')
    await f.wl('wl factory stop')
    await watch
    await f.wl('wl factory report')
    await f.wl('wl policy report')
  })
})

it('has what every command of a story prints', () =>
  expectKept('docs/stories/examples.json', shownIn('stories')))
