// The format command wl check --for runs before the checks: declared, detected or none (#259).
import { expect, it } from 'vitest'
import { formatCommand } from '../../src/check/detect.js'
import { run } from '../../src/cli/run.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const pkg = (scripts: Record<string, string>) => JSON.stringify({ name: 'fixture', scripts })

it.each([
  [
    'a package format script',
    { 'package.json': pkg({ format: 'prettier --write .' }) },
    'npm run format',
  ],
  [
    'the package manager its lockfile names',
    { 'package.json': pkg({ format: 'prettier --write .' }), 'pnpm-lock.yaml': '' },
    'pnpm run format',
  ],
  ['no format script', { 'package.json': pkg({ lint: 'eslint .' }) }, null],
  ['no package', { 'README.md': '# fixture\n' }, null],
  [
    'a declared command',
    { '.wholeloop/config.json': JSON.stringify({ format: 'gofmt -w .' }) },
    'gofmt -w .',
  ],
  [
    'none',
    {
      'package.json': pkg({ format: 'prettier --write .' }),
      '.wholeloop/config.json': JSON.stringify({ format: 'none' }),
    },
    null,
  ],
])('detects %s', (_name, files, command) => {
  expect(formatCommand(tempRepo(files))?.command ?? null).toBe(command)
})

it('shows the format command in wl doctor', async () => {
  const repo = tempRepo({ 'package.json': pkg({ format: 'prettier --write .' }) })
  const io = memoryIo(repo, { PATH: process.env.PATH, HOME: tempDir(), WHOLELOOP_HOME: tempDir() })
  await run(['doctor', '--json'], io)
  expect(JSON.parse(io.stdout.join('')).findings).toContainEqual({
    name: 'format',
    ok: true,
    detail: 'npm run format, run before the checks of each attempt (the package format script)',
  })
})
