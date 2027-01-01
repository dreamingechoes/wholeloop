// Refused native file calls keep their target without exposing the machine's absolute paths.
import { expect, it } from 'vitest'
import { tracePath } from '../../adapters/headless.js'
import { BUNDLED_ADAPTERS } from '../../adapters/index.js'

const context = {
  cwd: '/fixture/worktree',
  roots: ['/fixture/config/skills/wl-plan', '/fixture/store'],
}
const reference = '/fixture/config/skills/wl-plan/references/spec-guide.md'
const command = (client: string, event: unknown) =>
  BUNDLED_ADAPTERS[client]?.headless.trace(JSON.stringify(event), context).commands

it('names the refused Claude file tool and preserves its other native commands', () => {
  expect(
    command('claude', {
      type: 'result',
      permission_denials: [
        { tool_name: 'Read', tool_input: { file_path: reference } },
        { tool_name: 'Edit', tool_input: { file_path: '/fixture/worktree/src/title.ts' } },
        { tool_name: 'Bash', tool_input: { command: `cat ${reference}` } },
      ],
    }),
  ).toEqual([
    { command: 'read references/spec-guide.md', refused: true, read: reference },
    { command: 'edit src/title.ts', refused: true },
    { command: 'cat references/spec-guide.md', refused: true },
  ])
})

it('names the refused Codex read command and file-tool paths', () => {
  expect(
    command('codex', {
      type: 'item.completed',
      item: {
        type: 'command_execution',
        command: `cat ${reference}`,
        aggregated_output: 'Permission denied',
      },
    }),
  ).toEqual([{ command: 'cat references/spec-guide.md', refused: true }])
  // What a command read can speak about permissions, and it was not refused for that.
  const guide = { aggregated_output: 'Stay within the permissions of the person.', exit_code: 0 }
  expect(
    command('codex', {
      type: 'item.completed',
      item: { type: 'command_execution', command: 'cat guide.md', ...guide },
    }),
  ).toEqual([{ command: 'cat guide.md', refused: false }])
  expect(
    command('codex', {
      type: 'item.completed',
      item: {
        type: 'mcp_tool_call',
        tool: 'read_file',
        arguments: { path: reference },
        error: { message: 'Permission denied' },
      },
    }),
  ).toEqual([{ command: 'read_file references/spec-guide.md', refused: true, read: reference }])
  expect(
    command('codex', {
      type: 'item.completed',
      item: {
        type: 'file_change',
        changes: [{ path: '/fixture/worktree/src/title.ts' }],
        error: { message: 'Permission denied' },
      },
    }),
  ).toEqual([{ command: 'edit src/title.ts', refused: true }])
})

it.each([
  { input: { filePath: reference }, label: 'references/spec-guide.md' },
  { input: { path: '/fixture/store/spec.md' }, label: 'spec.md' },
  { input: { file_path: '.wholeloop/work/task/spec.md' }, label: '.wholeloop/work/task/spec.md' },
  { input: { path: '/fixture/worktree/src/title.ts' }, label: 'src/title.ts' },
  { input: { path: '/fixture/other/denied.md' }, label: '../other/denied.md' },
])('names the OpenCode file refusal as $label', ({ input, label }) => {
  expect(
    command('opencode', {
      type: 'tool_use',
      part: { tool: 'read', state: { status: 'error', input, error: 'Permission rejected' } },
    }),
  ).toEqual([{ command: `read ${label}`, refused: true, read: Object.values(input)[0] }])
})

it.each([
  [
    'claude',
    (tool: string, input: object) => ({
      type: 'result',
      permission_denials: [{ tool_name: tool, tool_input: input }],
    }),
  ],
  [
    'codex',
    (tool: string, input: object) => ({
      type: 'item.completed',
      item: {
        type: 'mcp_tool_call',
        tool,
        arguments: input,
        error: { message: 'Permission denied' },
      },
    }),
  ],
  [
    'opencode',
    (tool: string, input: object) => ({
      type: 'tool_use',
      part: { tool, state: { status: 'error', input, error: 'Permission rejected' } },
    }),
  ],
])('says where a refused search of %s was', (client, event) => {
  const read = (tool: string, input: object) => command(client, event(tool, input))?.[0]?.read
  expect(read('grep', { pattern: '/title/', path: '/elsewhere' })).toBe('/elsewhere')
  expect(read('grep', { pattern: '/title/' })).toBe('.')
  expect(read('glob', { pattern: '/elsewhere/**' })).toBe('/elsewhere/**')
  expect(read('edit', { path: '/elsewhere/a.ts' })).toBeUndefined()
})

it('does not make a missing file into a permission refusal', () => {
  expect(
    command('opencode', {
      type: 'tool_use',
      part: {
        tool: 'read',
        state: { status: 'error', input: { path: reference }, error: 'File not found' },
      },
    }),
  ).toEqual([])
  expect(tracePath(reference)).toBe('spec-guide.md')
})

it.each([
  ['claude', { type: 'result', result: 'Which format?' }],
  ['codex', { type: 'item.completed', item: { type: 'agent_message', text: 'Which format?' } }],
  ['opencode', { type: 'text', part: { type: 'text', text: 'Which format?' } }],
])('keeps the last message of a %s turn', (client, event) => {
  expect(BUNDLED_ADAPTERS[client]?.headless.trace(JSON.stringify(event)).message).toBe(
    'Which format?',
  )
})

it.each([
  [
    'codex',
    { type: 'turn.completed' },
    {
      type: 'item.completed',
      item: { type: 'command_execution', command: 'cat titles.sh', exit_code: 0 },
    },
  ],
  [
    'claude',
    { type: 'result', permission_denials: [] },
    {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'titles.sh' } }] },
    },
  ],
  [
    'opencode',
    { type: 'step_finish' },
    { type: 'tool_use', part: { tool: 'read', state: { status: 'completed' } } },
  ],
] as const)(
  'distinguishes a silent %s turn from a file inspection and an incomplete trace',
  (client, end, read) => {
    const trace = (...events: unknown[]) =>
      BUNDLED_ADAPTERS[client]?.headless.trace(
        events.map((event) => JSON.stringify(event)).join('\n'),
      ).inspectedFile
    expect(trace({})).toBeUndefined()
    expect(trace(end)).toBe(false)
    expect(trace(read, end)).toBe(true)
  },
)

it.each([
  ["/bin/zsh -lc 'cat titles.js'", true],
  ['/bin/bash -c "sed -n 1,20p titles.js"', true],
  ["/bin/zsh -lc '/bin/cat titles.js'", true],
  ["/bin/zsh -lc 'ls src'", false],
  ["/bin/zsh -lc 'rg --files src'", false],
  ['/bin/zsh -lc \'echo "cat titles.js"\'', false],
] as const)('knows whether %s opened a file', (command, opened) => {
  const events = [
    { type: 'item.completed', item: { type: 'command_execution', command, exit_code: 0 } },
    { type: 'turn.completed' },
  ]
  expect(
    BUNDLED_ADAPTERS.codex?.headless.trace(events.map((one) => JSON.stringify(one)).join('\n'))
      .inspectedFile,
  ).toBe(opened)
})

it('keeps the answer after a search prints source and the last pattern misses', () => {
  const command = 'cat reader.ts; rg absent'
  const output = 'const denied = permissionRefused(error)\nconst rejected = false'
  const events = [
    { type: 'command_execution', command, aggregated_output: output, exit_code: 1 },
    { type: 'agent_message', text: 'Complete answer' },
  ].map((item) => JSON.stringify({ type: 'item.completed', item }))
  expect(BUNDLED_ADAPTERS.codex?.headless.trace(events.join('\n'), context)).toMatchObject({
    commands: [{ command, refused: false }],
    message: 'Complete answer',
  })
})

it('keeps a shell denial with exit code one', () => {
  expect(
    command('codex', {
      type: 'item.completed',
      item: {
        type: 'command_execution',
        command: 'cat private',
        exit_code: 1,
        aggregated_output: 'cat: private: Permission denied',
      },
    }),
  ).toEqual([{ command: 'cat private', refused: true }])
})
