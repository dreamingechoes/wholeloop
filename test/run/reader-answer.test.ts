// A denied command cannot invalidate a later answer that the caller can check.
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { readOnlyTurn } from '../../src/run/reader.js'
import { tempDir } from '../helpers/temp.js'

it.each(['', 'Complete answer'])(
  'reports the refusal only without an answer (%s)',
  async (text) => {
    const adapter = ADAPTERS.codex
    if (!adapter) throw new Error('Missing adapter.')
    const work = tempDir()
    const bin = tempDir()
    const items = [
      { type: 'command_execution', command: 'cat private', aggregated_output: 'Permission denied' },
      { type: 'agent_message', text },
    ]
    const lines = items.map((item) => JSON.stringify({ type: 'item.completed', item }))
    writeExecutable(
      join(bin, adapter.id),
      `#!${process.execPath}
console.log(${JSON.stringify(lines.join('\n'))})
`,
    )
    const read = await readOnlyTurn({
      adapter,
      model: null,
      work,
      root: work,
      store: tempDir(),
      limit: 120_000,
      prompt: 'Read the change.',
      env: { PATH: bin, HOME: work },
      marks: {},
    })
    if (text) {
      expect(read.message).toBe(text)
      expect(read.problem).toBeUndefined()
    } else {
      expect(read.problem).toContain('which it cannot run')
    }
  },
)
