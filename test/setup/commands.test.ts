// The commands that a project names are proposals for the person (#639): the ones that need a host, a
// service or a secret stay out, and nothing of the project runs to find them.
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { checkName, commandsIn, documentCommands } from '../../src/setup/commands.js'
import { pipelineCommands } from '../../src/setup/pipeline.js'
import { tempDir } from '../helpers/temp.js'

const WORKFLOW = `on: push
jobs:
  quality:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Prepare
        run: ./tools/fetch-deps
      - run: |
          # Every module.
          verify-all --strict \\
            --colour never
          echo done
      - name: Api
        working-directory: services/api
        run: "./test"
      - name: Report
        env:
          TOKEN: \${{ secrets.REPORT_TOKEN }}
        run: ./test --report
      - run: ./test --shard \${{ matrix.shard }}
  database:
    services:
      store:
        image: store:9
    steps:
      - run: ./test --with-store
  after:
    steps:
      - run: cd web
      - run: |
          cd web
          ./verify
`

it.each([
  [
    'steps, blocks, folders and what only the host has',
    WORKFLOW,
    [
      './tools/fetch-deps',
      'verify-all --strict --colour never',
      'echo done',
      'cd services/api && ./test',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the text of a pipeline.
      './test --shard ${{ matrix.shard }}',
      'cd web && ./verify',
    ],
  ],
  [
    'lists of commands',
    'stages: [test]\nunit:\n  before_script:\n    - prepare-it\n  script:\n    - check-it --all\n    - "quoted: check"\nlint:\n  script: lint-it\n',
    ['prepare-it', 'check-it --all', 'quoted: check', 'lint-it'],
  ],
  [
    'a list at the column of its key, and a folded block',
    'steps:\n- command:\n  - one test\n- script: >-\n    two test\n    --all\n',
    ['one test', 'two test --all'],
  ],
  [
    'a pipeline that is a program',
    "pipeline { stages { stage('Test') { steps { sh './check all'\n sh(\"./lint\") } } } }",
    ['./check all', './lint'],
  ],
  ['text that is not a pipeline', '{ "run": [1, 2] }\n\n---\nscript\n', []],
])('reads the commands of a pipeline: %s', (_, text, expected) => {
  expect(pipelineCommands(text)).toEqual(expected)
})

it('reads the commands of a document, without what they answered', () => {
  const text = `# Working here

Run \`./verify --all\` before you push, and never \`main\`. It ends in \`TEST PASS\`.

\`\`\`console
$ prepare-tests   # once
ready to test
\`\`\`

\`\`\`js
test('not a command')
\`\`\`

    $ lint-everything .
`
  expect(documentCommands(text)).toEqual(['prepare-tests', 'lint-everything .', './verify --all'])
})

function files(content: Record<string, string>) {
  const root = tempDir()
  for (const [file, text] of Object.entries(content)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
    if (text.startsWith('#!')) chmodSync(join(root, file), 0o755)
  }
  return root
}

it('proposes what proves a change and what prepares it, each with its file', () => {
  const root = files({
    '.github/workflows/check.yml': WORKFLOW,
    Makefile: 'VERSION := 1\nverify: deps\n\t./verify\ndeps:\n\t./get\ndeploy-test:\n\t./deploy\n',
    'CONTRIBUTING.md': 'Use `./verify --all`, and `sudo ./test`. Then `wl check`.\n',
    'run-tests.sh': '#!/bin/sh\ntouch ran\n',
    'scripts/test-notes.txt': 'Not a program.\n',
    'src/README.md': '`./test --inner`\n',
  })
  const { proof, prepare } = commandsIn(root)
  expect(proof).toEqual([
    { command: 'verify-all --strict --colour never', file: '.github/workflows/check.yml' },
    { command: 'cd services/api && ./test', file: '.github/workflows/check.yml' },
    { command: 'cd web && ./verify', file: '.github/workflows/check.yml' },
    { command: 'make verify', file: 'Makefile' },
    { command: './verify --all', file: 'CONTRIBUTING.md' },
  ])
  expect(prepare).toEqual([
    { command: './tools/fetch-deps', file: '.github/workflows/check.yml' },
    { command: 'make deps', file: 'Makefile' },
  ])
  expect(existsSync(join(root, 'ran'))).toBe(false)
  expect(commandsIn(files({ 'run-tests.sh': '#!/bin/sh\n' })).proof).toEqual([
    { command: './run-tests.sh', file: 'run-tests.sh' },
  ])
  // Their names say nothing, and nothing else does, so the person is who knows.
  const unsaid = [
    { command: './collect', file: 'README.md' },
    { command: './prove', file: 'README.md' },
  ]
  const named = {
    'README.md': 'Run `./collect` once, then `./prove`. It reads `./rules` and `./rules/a`.\n',
    collect: '#!/bin/sh\n',
    prove: '#!/bin/sh\n',
    'rules/a': '',
  }
  expect(commandsIn(files(named))).toEqual({ proof: unsaid, prepare: unsaid })
  expect(commandsIn(files({ 'notes.txt': 'Nothing.\n' }))).toEqual({ proof: [], prepare: [] })
})

it('names a check by what its command says', () => {
  expect(checkName('./run-tests', [])).toBe('test')
  expect(checkName('./run-tests --slow', ['test', 'test-2'])).toBe('test-3')
  expect(checkName('lint-all', ['test'])).toBe('lint')
  expect(checkName('./prove', [])).toBe('check')
})
