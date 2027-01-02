// The examples where a policy works with nobody there, in a project with the walls that it needs (#715, #790).
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, it } from 'vitest'
import { reservedFolder } from '../../src/state/reserved.js'
import * as project from './examples-project.js'
import { alone, atTheSameMoment, expectKept, linesOf } from './invented.js'

atTheSameMoment()

describe('the examples with a policy', () => {
  it('one pass over a queue', async () => {
    const f = await alone('invoices-show-month-as-number')
    await f.wl('wl policy extend --expires 14')
    await f.wl('wl policy show')
    await f.wl('wl factory next')
    await f.wl('wl factory')
    await f.wl('wl factory report')
    await f.wl('wl policy report')
    await f.wl('wl cost --by difficulty')
    await f.wl('wl policy revoke')
  })

  it('a question of a model, and its answer', async () => {
    const f = await alone('invoices-show-month-as-number')
    f.write('question', 'Should the month have its whole name?')
    await f.wl('wl factory')
    await f.wl('wl status invoices-show-month-as-number')
    await f.wl('wl answer invoices-show-month-as-number "Yes, with its whole name"')
  })

  it('one change from a terminal', async () => {
    const f = await alone('clear-dates')
    await f.wl('wl plan start clear-dates --type fix "Show dates as day, month and year"')
    await f.wl('wl run clear-dates', 3)
    await f.wl('wl cost clear-dates')
    await f.wl('wl cost')
  })

  it('a review from several angles, of a spec and of its change', async () => {
    const f = await alone('clear-dates')
    f.write('found.json', JSON.stringify(project.FOUND))
    await f.wl('wl plan start clear-dates "Show dates as day, month and year"')
    f.doc('clear-dates', 'spec.md', project.SPEC)
    await f.wl('wl plan check clear-dates')
    await f.wl('wl plan review clear-dates')
    await f.wl('wl plan reserve clear-dates')
    f.here(() => {
      const id = f.work('clear-dates')?.id ?? ''
      const folder = reservedFolder(f.store, id)
      writeFileSync(join(folder, 'reserved.md'), project.RESERVED)
      writeFileSync(join(folder, 'one-digit.mjs'), project.ONE_DIGIT)
    })
    await f.wl('wl plan reserve clear-dates --check')
    await f.wl('wl plan check clear-dates')
    await f.wl('wl plan approve clear-dates')
    await f.wl('wl build start clear-dates')
    const worktree = resolve(f.root, f.work('clear-dates')?.worktree ?? '')
    for (const [name, text] of Object.entries(project.BUILT))
      writeFileSync(join(worktree, name), text)
    await f.wl('wl check --for clear-dates')
    await f.wl('wl qa show clear-dates', 3)
    await f.wl('wl review run clear-dates')
    await f.wl(
      'wl policy grant --until merged --points spec,result,ready,merge --review angles --merges 3 --preview',
    )
    // The pages show these from the project where a person does all of it, in examples.test.ts.
    for (const line of [
      'wl plan start clear-dates "Show dates as day, month and year"',
      'wl plan check clear-dates',
      'wl plan approve clear-dates',
      'wl build start clear-dates',
      'wl check --for clear-dates',
    ])
      f.again(line)
  })
})

it('has the output of every command of them', () =>
  expectKept('docs/reference/alone.json', linesOf('reference')))
