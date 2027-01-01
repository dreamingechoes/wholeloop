// The workflows run the code of anybody, so each way of giving it more than it needs fails here.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { workflowProblems } from '../../scripts/workflows.mjs'

const FOLDER = '.github/workflows'
const SHA = 'a'.repeat(40)
const CANCELS = `\${{ github.event_name == 'pull_request' }}`
const KEY = `npm ci --key \${{ secrets.KEY }}`
const GOOD = `on:
  pull_request:
    types: [opened]
  push:
    branches: [main]

concurrency:
  group: \${{ github.workflow }}-\${{ github.event.pull_request.number || github.sha }}
  cancel-in-progress: ${CANCELS}

permissions:
  contents: read

jobs:
  gate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@${SHA} # v6
      - uses: ./.github/actions/own
      - run: npm ci
`

it('gives the code of a pull request nothing but permission to read', () => {
  const files = readdirSync(FOLDER)
  expect(files).toEqual(expect.arrayContaining(['check.yml', 'subjects.yml']))
  for (const file of files)
    expect(workflowProblems(file, readFileSync(join(FOLDER, file), 'utf8'))).toEqual([])
  expect(workflowProblems('good.yml', GOOD)).toEqual([])
})

const WRITES = 'asks for permission to write in the code.'
const REQUEST = 'gives a permission to write to the code of a pull request.'
const CANCEL =
  'has to cancel the checks of an earlier push to a pull request, and never the ones of main.'
it.each<[string, string, string, string[]]>([
  [
    'no permissions',
    'permissions:\n  contents: read\n',
    '',
    ['does not say its permissions, so it gets the ones of the repository.'],
  ],
  ['permission to write', 'contents: read', 'contents: write', [WRITES, REQUEST]],
  ['it in quotes', 'contents: read', '"contents": "write" # soon', [WRITES, REQUEST]],
  [
    'every permission',
    'permissions:\n  contents: read',
    'permissions: write-all',
    [WRITES, REQUEST],
  ],
  ['permission to write a comment', 'contents: read', 'pull-requests: write', [REQUEST]],
  [
    'permission only in its job',
    '    steps:',
    '    permissions: { contents: write }\n    steps:',
    [WRITES, REQUEST],
  ],
  [
    'an action by its version',
    `checkout@${SHA}`,
    'checkout@v6',
    ['uses actions/checkout@v6 without its complete commit.'],
  ],
  [
    'an action by a short commit',
    `checkout@${SHA}`,
    'checkout@aaaaaaa',
    ['uses actions/checkout@aaaaaaa without its complete commit.'],
  ],
  [
    'an image by its name',
    `actions/checkout@${SHA}`,
    'docker://node:22',
    ['uses docker://node:22 without its complete commit.'],
  ],
  [
    'a start that trusts a fork',
    '  pull_request:',
    '  pull_request_target:',
    ['starts with pull_request_target, which gives secrets to the code of a fork.'],
  ],
  [
    'a start after another workflow',
    '  push:',
    '  workflow_run:\n  push:',
    ['starts with workflow_run, which gives secrets to the code of a fork.'],
  ],
  ['a secret', 'run: npm ci', `run: ${KEY}`, ['gives a secret to the code of a pull request.']],
  [
    'every secret',
    'run: npm ci',
    'run: npm ci\n    secrets: inherit',
    ['gives a secret to the code of a pull request.'],
  ],
  ['nothing that cancels', CANCELS, 'false', [CANCEL]],
  ['something that cancels main', CANCELS, 'true', [CANCEL]],
])('finds a workflow with %s', (_, from, to, problems) => {
  expect(GOOD.split(from)).toHaveLength(2)
  const text = GOOD.replace(from, () => to)
  expect(workflowProblems('bad.yml', text)).toEqual(problems.map((one) => `bad.yml ${one}`))
})

it('lets a workflow without pull requests use a secret and sign what it made', () => {
  const release = GOOD.replace(/ {2}pull_request:\n.*\n/, '')
    .replace('contents: read', 'contents: read\n  id-token: write')
    .replace('run: npm ci', `run: ${KEY}`)
  expect(workflowProblems('release.yml', release)).toEqual([])
})
