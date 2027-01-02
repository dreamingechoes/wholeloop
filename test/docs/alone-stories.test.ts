// The stories where a policy works with nobody there, which take longer than those of a person (#738, #790).
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'vitest'
import { readRun } from '../../src/state/store.js'
import { eventually } from '../helpers/crash.js'
import * as project from './examples-project.js'
import {
  alone,
  atTheSameMoment,
  enclose,
  expectKept,
  linesOf,
  MINUTE,
  scripted,
} from './invented.js'

atTheSameMoment()

describe('the stories with a policy', () => {
  it('a change through the full flow', async () => {
    const f = await scripted(project.FULL_FLOW)
    await f.wl('wl config set flow full --user')
    await f.wl('wl flow')
    // The log has the readers in the order in which they end, so here they go one by one.
    await f.wl('wl config set review-parallel 1 --user')
    await enclose(f)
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

it('has what every command of them prints', () =>
  expectKept('docs/stories/alone.json', linesOf('stories')))
