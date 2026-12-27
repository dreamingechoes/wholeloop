import { afterEach, describe, expect, it } from 'vitest'
import { LiveLines } from '../../src/cli/live.js'
import { during } from '../../src/shared/progress.js'
import { screen, withoutColour } from '../helpers/terminal.js'

let stop = () => {}
afterEach(() => stop())

function watched(columns = 60) {
  let now = 0
  let output = ''
  const live = new LiveLines(
    (text) => {
      output += text.replaceAll('\n', '\r\n')
    },
    () => columns,
    { now: () => now },
  )
  stop = () => live.stop()
  return {
    live,
    pass: (seconds: number) => {
      now += seconds * 1000
      live.render()
    },
    seen: () => screen(output).filter(Boolean),
    text: (text: string) =>
      live.write(() => {
        output += `${text}\r\n`
      }),
    raw: () => output,
  }
}

describe('the line of a step', () => {
  it('shows its time, and how it ended', () => {
    const { live, pass, seen } = watched()
    const lint = live.step('lint')
    pass(3)
    expect(seen()).toEqual(['· lint  3s'])
    lint.end(true)
    const types = live.step('typecheck')
    pass(65)
    types.end(false)
    live.step('test', () => 'Check 1 passed\n  and more')
    pass(0)
    expect(seen()).toEqual([
      '✓ lint       3s',
      '✗ typecheck  1m 5s',
      '· test       0s',
      '  Check 1 passed and more',
    ])
  })

  it('takes one row, however narrow the terminal is', () => {
    const { live, pass, raw } = watched(24)
    live.step('a step with a long name', () => 'and a note that does not fit')
    pass(1)
    const rows = withoutColour(raw()).split('\r\n').filter(Boolean)
    expect(rows).toEqual(['· a step with a long n…', '  and a note that does…'])
  })

  it('leaves only the text of the command', () => {
    const { live, pass, seen, text } = watched()
    live.step('lint').end(true)
    const test = live.step('test')
    pass(1)
    text('Two checks passed.')
    pass(1)
    expect(seen()).toEqual(['Two checks passed.', '· test  2s'])
    test.end(true)
    live.stop()
    expect(seen()).toEqual(['Two checks passed.'])
  })

  it('goes on when what it reads fails', () => {
    const { live, pass, seen } = watched()
    live.step('build', () => {
      throw new Error('The record is being written.')
    })
    pass(2)
    expect(seen()).toEqual(['· build  2s'])
  })

  it('leaves an interruption to the command that handles it', () => {
    const handled: string[] = []
    // Registered before the step, as the watch of a factory is.
    process.once('SIGINT', () => handled.push('the command'))
    const { live, pass, seen } = watched()
    live.step('build')
    pass(1)
    process.emit('SIGINT', 'SIGINT')
    expect(handled).toEqual(['the command'])
    expect(seen()).toEqual([])
    expect(process.listenerCount('SIGINT')).toBe(0)
  })

  it('leaves no listener behind', () => {
    const count = () =>
      ['exit', 'SIGINT', 'SIGTERM', 'SIGHUP'].map((name) => process.listenerCount(name))
    const before = count()
    const { live } = watched()
    live.step('lint')
    expect(count()).toEqual(before.map((number) => number + 1))
    live.stop()
    expect(count()).toEqual(before)
  })
})

describe('during', () => {
  it('gives back the result, and marks work that throws as failed', async () => {
    const { live, pass, seen } = watched()
    expect(await during(live, 'one', () => 1)).toBe(1)
    await during(
      live,
      'two',
      () => 2,
      () => false,
    )
    await expect(
      during(live, 'three', () => {
        throw new Error('No.')
      }),
    ).rejects.toThrow('No.')
    pass(0)
    expect(seen()).toEqual(['✓ one    0s', '✗ two    0s', '✗ three  0s'])
  })

  it('only does the work where nobody watches', async () => {
    expect(await during(undefined, 'one', () => 1)).toBe(1)
  })
})
