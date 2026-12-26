// The answers of the models that write reserved checks and read them again (#684).
import { describe, expect, it } from 'vitest'
import {
  parseVerdicts,
  parseWritten,
  secondLookPrompt,
  writerPrompt,
} from '../../src/plan/reserve-prompt.js'

const place = { asked: 'work/asked.md', spec: 'work/spec.md', guide: 'work/guide.md', rules: [] }

describe('what a model wrote', () => {
  it('is read with its files, whatever is around it', () => {
    const answer = [
      'I read the code first.',
      '',
      '### 1. An empty list prints nothing',
      '**Command:** `sh reserved/empty.sh`',
      'File: `reserved/empty.sh`',
      '````sh',
      'set -eu',
      '```',
      '### not a rule',
      '```',
      '````',
      'File: data/one.json',
      '~~~',
      '{}',
      '~~~',
      '',
      '### The list opens in the app',
      'App command: curl -f "$WHOLELOOP_APP_URL"',
      '',
      '## That is all',
    ].join('\r\n')
    expect(parseWritten(answer)).toEqual({
      problems: [],
      rules: [
        {
          ...{ text: 'An empty list prints nothing', app: false },
          command: 'sh reserved/empty.sh',
          files: [
            { path: 'empty.sh', content: 'set -eu\n```\n### not a rule\n```\n' },
            { path: 'data/one.json', content: '{}\n' },
          ],
        },
        {
          ...{ text: 'The list opens in the app', app: true },
          ...{ command: 'curl -f "$WHOLELOOP_APP_URL"', files: [] },
        },
      ],
    })
  })

  it.each(['../out.sh', '/tmp/out.sh', 'reserved.md', '.hidden', 'a/../../b'])(
    'never leaves a file at %s',
    (path) => {
      const { rules, problems } = parseWritten(
        `### A rule\nCommand: sh x.sh\nFile: ${path}\n\`\`\`\nexit 1\n\`\`\`\n`,
      )
      expect(rules).toMatchObject([{ files: [] }])
      expect(problems).toHaveLength(1)
    },
  )

  it('says which file has no end or is too long', () => {
    const start = '### A rule\nCommand: sh reserved/a.sh\nFile: a.sh\n```\n'
    expect(parseWritten(`${start}exit 1`).problems).toEqual(['The file a.sh has no end.'])
    expect(parseWritten(`${start}${'x'.repeat(70_000)}\n\`\`\``).problems).toEqual([
      'The file a.sh is too long.',
    ])
  })

  it('has no rule when it says so', () => {
    expect(parseWritten('No checks.')).toEqual({ rules: [], problems: [] })
  })
})

it('reads one answer for each check, in the forms that models use', () => {
  expect([
    ...parseVerdicts(
      '1. asked: The task says every space.\n- **2. beyond**: It wants a name.\n3) Asked\nNothing else.',
    ),
  ]).toEqual([
    [0, { asked: true, why: 'The task says every space.' }],
    [1, { asked: false, why: 'It wants a name.' }],
    [2, { asked: true, why: 'It gave no reason.' }],
  ])
})

it('asks with the numbers of the settings, and with what was wrong', () => {
  const asked = { limit: 2, level: 'hard', app: false } as const
  const first = writerPrompt(place, asked)
  expect(first).toContain('Write up to 2 checks')
  expect(first).toContain('The task is hard.')
  expect(first).not.toContain('App command')
  expect(first).not.toContain('Your first answer')
  const again = writerPrompt(place, {
    ...asked,
    app: true,
    before: { answer: 'The first one.', problems: ['It gave no answer.'] },
  })
  expect(again).toContain('App command')
  expect(again).toContain('- It gave no answer.\n\nThe first one.')
})

it('shows each file to the second reader in a block that nothing in it closes', () => {
  const files = [{ path: 'a.md', content: '````\ntext\n````\n' }]
  const prompt = secondLookPrompt(
    place,
    [{ text: 'A rule', app: false, command: 'cat reserved/a.md', files }],
    false,
  )
  expect(prompt).toContain('1. A rule\nCommand: cat reserved/a.md\nFile: a.md\n`````\n````\ntext')
})
