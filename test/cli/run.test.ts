import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { COMMANDS } from '../../src/cli/commands.js'
import { EXIT } from '../../src/cli/errors.js'
import { commandHelp, helpText, run } from '../../src/cli/run.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const binary = (...args: string[]) =>
  spawnSync(process.execPath, ['dist/wl.mjs', ...args], { encoding: 'utf8' })

describe('wl dispatch', () => {
  it.each([[[]], [['--help']], [['-h']], [['help']]])('prints help for %j', async (argv) => {
    const io = memoryIo()
    expect(await run(argv, io)).toBe(EXIT.ok)
    expect(io.stdout.join('\n')).toBe(helpText())
  })

  it('prints the package version', async () => {
    const io = memoryIo()
    expect(await run(['--version'], io)).toBe(EXIT.ok)
    expect(io.stdout).toEqual([version])
  })

  it('refuses an unknown command with a usage error', async () => {
    const io = memoryIo()
    expect(await run(['frobnicate'], io)).toBe(EXIT.usage)
    expect(io.stderr).toEqual(['Unknown command "frobnicate". Run wl --help.'])
  })
})

describe('help for each command', () => {
  const cases = Object.keys(COMMANDS).flatMap((name) => [
    [name, '--help'],
    [name, '-h'],
  ])
  it.each(cases)('wl %s %s prints its summary and every form', async (name, flag) => {
    const command = COMMANDS[name]
    if (!command) throw new Error(name)
    const io = memoryIo()
    expect(await run([name, flag], io)).toBe(EXIT.ok)
    const text = io.stdout.join('\n')
    expect(text).toBe(commandHelp(name, command))
    expect(text.startsWith(`wl ${name}: ${command.summary}`)).toBe(true)
    for (const form of command.usage) expect(text).toContain(`  ${form}`)
    expect(command.usage.length).toBeGreaterThan(0)
  })

  it('wins over the rest of the arguments, but not after --', async () => {
    const io = memoryIo()
    expect(await run(['build', 'commit', 'some-work', '--help'], io)).toBe(EXIT.ok)
    expect(io.stdout.join('\n')).toContain('wl build commit <slug>')
    // A real repository and store, so the command after -- runs where it can do no harm.
    const literal = memoryIo(tempRepo(), { ...process.env, WHOLELOOP_HOME: tempDir() })
    expect(await run(['plan', 'start', 'tidy-titles', '--', '--help'], literal)).toBe(EXIT.ok)
    expect(literal.stdout.join('\n')).not.toContain('Usage:')
  })
})

describe('the built binary', () => {
  it('prints its version', () => {
    expect(execFileSync(process.execPath, ['dist/wl.mjs', '--version'], { encoding: 'utf8' })).toBe(
      `${version}\n`,
    )
  })

  it('prints help', () => {
    const result = binary('--help')
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('Usage: wl <command> [options]')
  })

  it('lets doctor report a Node version older than SQLite support', () => {
    const stub = "Object.defineProperty(process.versions, 'node', { value: '22.12.0' })"
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        `data:text/javascript,${encodeURIComponent(stub)}`,
        'dist/wl.mjs',
        'doctor',
        '--json',
      ],
      { env: { ...isolatedClientEnv(), WHOLELOOP_HOME: tempDir() }, encoding: 'utf8' },
    )
    expect(result.status).toBe(1)
    expect(JSON.parse(result.stdout).findings).toContainEqual({
      name: 'Node.js',
      ok: false,
      detail: '22.12.0. Install Node.js 22.13 or newer and run wl doctor again.',
    })
  })

  it('exits with code 2 on an unknown command', () => {
    const result = binary('frobnicate')
    expect(result.status).toBe(2)
    expect(result.stderr).toBe('Unknown command "frobnicate". Run wl --help.\n')
  })

  it('starts with a node shebang so it can be installed as a bin', () => {
    expect(readFileSync('dist/wl.mjs', 'utf8').startsWith('#!/usr/bin/env node\n')).toBe(true)
  })
})
