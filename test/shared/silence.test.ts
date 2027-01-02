// What counts as silence: nothing printed, and no command of the client at work (#793).
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BUNDLED_ADAPTERS } from '../../adapters/index.js'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { runTurn, SILENT } from '../../src/shared/headless.js'
import { tempDir } from '../helpers/temp.js'

const working = (id: string) =>
  BUNDLED_ADAPTERS[id]?.headless.silence?.working ?? (() => ({ opens: [], closes: [] }))

const LINES = {
  claude: {
    opens: {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash' }] },
    },
    closes: { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1' }] } },
    says: { type: 'assistant', message: { content: [{ type: 'text', text: 'Thinking' }] } },
  },
  codex: {
    opens: { type: 'item.started', item: { id: 't1', type: 'command_execution' } },
    closes: { type: 'item.completed', item: { id: 't1', type: 'command_execution' } },
    says: { type: 'item.completed', item: { id: 't2', type: 'reasoning' } },
  },
}

/** A client that prints each line, and waits the seconds that come after it. */
async function turn(id: keyof typeof LINES, script: [keyof (typeof LINES)['claude'], number][]) {
  const client = join(tempDir(), 'client')
  const steps = script.map(
    ([name, wait]) => `printf '%s\\n' '${JSON.stringify(LINES[id][name])}'\nsleep ${wait}`,
  )
  writeExecutable(client, `#!/bin/sh\n${steps.join('\n')}\n`)
  return runTurn(client, [], tempDir(), { PATH: process.env.PATH }, 600_000, undefined, undefined, {
    silence: { limitMs: 3000, working: working(id) },
  })
}

describe.concurrent.each(['claude', 'codex'] as const)('a turn of %s', (id) => {
  it('ends when it says nothing with no command at work', async () => {
    const { error, silent } = await turn(id, [
      ['says', 0],
      ['opens', 0],
      ['closes', 600],
    ])
    expect({ error, silent }).toEqual({ error: SILENT, silent: { seconds: 3 } })
  })

  it('goes on while a command of its is at work', async () => {
    const { error } = await turn(id, [['opens', 8]])
    expect(error).toBeUndefined()
  })

  it('goes on while it prints a little', async () => {
    const { error } = await turn(
      id,
      Array.from({ length: 10 }, () => ['says', 0.8]),
    )
    expect(error).toBeUndefined()
  })
})

it('has no limit for a client that does not say when a command begins', () => {
  const without = Object.values(BUNDLED_ADAPTERS)
    .filter(({ headless }) => !headless.silence)
    .map(({ id }) => id)
  expect(without).toEqual(['opencode'])
})
