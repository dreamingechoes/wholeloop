// Measure live roles and shell processes. A queue of promises alone does not establish overlap.
import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import * as runner from '../../src/build/reserved.js'
import * as turns from '../../src/review/readers.js'
import { failure, project } from './qa-fixture.js'

function active() {
  let peak = 0
  let running = 0
  const observe = async <T>(work: () => Promise<T>) => {
    peak = Math.max(peak, ++running)
    try {
      return await work()
    } finally {
      running--
    }
  }
  return { observe, peak: () => peak }
}

it.each([1, 2])(
  'measures simultaneous readings and cases with one whole reader and review-parallel %i',
  async (limit) => {
    const criteria = Array.from({ length: 5 }, (_, i) => `Keep field ${i + 1}.`)
    const { run } = await project('opencode', 1, { parallel: limit, criteria })
    const reads = active()
    const cases = active()
    const start = turns.startReader
    const execute = runner.tryCommand
    const readers = vi
      .spyOn(turns, 'startReader')
      .mockImplementation((input) =>
        input.name.startsWith('criterion-') ? reads.observe(() => start(input)) : start(input),
      )
    const commands = vi
      .spyOn(runner, 'tryCommand')
      .mockImplementation((...args) => cases.observe(() => execute(...args)))
    try {
      const report = await run(
        {
          split: 'copy',
          criterion: 'copy',
          reader: { answers: [{ ...failure, command: 'sh titles.sh | grep -q fixed' }] },
        },
        true,
      )
      expect(report.criteria).toHaveLength(criteria.length)
      expect(report.turns.filter((entry) => entry.name.startsWith('criterion-'))).toHaveLength(5)
      expect(report.cases).toHaveLength(5)
      expect([reads.peak(), cases.peak()]).toEqual([limit, limit])
      expect(report.cases.map((item) => item.part)).toEqual([1, 2, 3, 4, 5])
    } finally {
      readers.mockRestore()
      commands.mockRestore()
    }
  },
)

it('asks once more after a trace with no file inspection and tells each role what to open', async () => {
  const { run, f } = await project('opencode', 2)
  const report = await run({ silent: ['reader-1', 'tests'], 'reader-2': { answers: [failure] } })
  const calls = readFileSync(f.log, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((item) => item.name)
  const prompts = (name: string) =>
    calls
      .filter((call) => call.name === name || call.name.startsWith(`${name}-`))
      .map((call) => call.prompt)
  expect(prompts('reader-1')).toHaveLength(2)
  expect(prompts('tests')).toHaveLength(2)
  expect(prompts('split')).toHaveLength(1)
  expect(prompts('reader-2')).toHaveLength(1)
  for (const single of ['split', 'judge']) {
    const prompt = prompts(single)[0]
    expect(prompt).not.toContain('Open the changed files')
  }
  expect(prompts('reader-2')[0]).toContain('Open the changed files')
  expect(prompts('reader-2')[0]).toContain('code that uses them')
  expect(prompts('reader-1')[1]).toContain('no file')
  expect(prompts('reader-2')[0]).not.toMatch(/avoid shell|do not call any tools/i)
  expect(report.missing).toEqual(['reader-1', 'tests'])
  expect(report.state).toBe('failed')
})

it.each([false, true])(
  'measures simultaneous shell assertions with a project wrapper: %s',
  async (shared) => {
    const { run, f } = await project('opencode', 3, { parallel: 2 })
    if (shared) {
      const wrapper = 'cd "$WHOLELOOP_WORKTREE" && sh -c "$WHOLELOOP_COMMAND"'
      const bound = await f.invoke(['config', 'bind', 'run.project', 'command', wrapper, '--user'])
      expect(bound.code, bound.err).toBe(0)
    }
    const times = active()
    const actual = runner.tryCommand
    const calls = vi
      .spyOn(runner, 'tryCommand')
      .mockImplementation((...args) => times.observe(() => actual(...args)))
    try {
      const report = await run({ reader: { answers: [failure] } })
      expect(report.cases).toHaveLength(3)
      expect(times.peak()).toBe(shared ? 1 : 2)
    } finally {
      calls.mockRestore()
    }
  },
)
