import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { COMMANDS, MOMENTS } from '../../src/cli/commands.js'
import { commandHelp, helpText, run } from '../../src/cli/run.js'
import { EXIT } from '../../src/shared/errors.js'
import { wrapForm } from '../../src/shared/wrap.js'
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
    expect(io.stderr).toEqual([
      'Unknown command "frobnicate".\nNext: run wl --help to see every command.',
    ])
  })
})

describe('the list of commands', () => {
  it('has every command once, under the moment when it is needed', () => {
    const listed = MOMENTS.flatMap(({ commands }) => commands)
    expect([...listed].sort()).toEqual(Object.keys(COMMANDS).sort())
  })

  it('fits in a narrow terminal', () => {
    expect(
      helpText()
        .split('\n')
        .filter((line) => line.length > 80),
    ).toEqual([])
  })
})

describe('wrapForm', () => {
  it.each([
    ['wl next [--json]', ['  wl next [--json]']],
    [
      'wl plan start <slug> [--type <type>|initiative] "<an idea>"',
      [
        '  wl plan start <slug>',
        '                [--type <type>|initiative]',
        '                "<an idea>"',
      ],
    ],
    // A group and a list of names that do not fit are broken inside.
    [
      'wl set <first-setting|second-setting|third-setting>',
      ['  wl set <first-setting|second-setting|', '         third-setting>'],
    ],
    [
      'wl go [--one <first value> | --two "<second value>"]',
      ['  wl go [--one <first value>', '        | --two "<second value>"]'],
    ],
  ])('breaks %s between its options', (form, lines) => {
    expect(wrapForm(form, 42)).toEqual(lines)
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
    // A long form is broken into lines, and keeps every word.
    const words = (value: string) => value.replace(/\s+/g, '')
    for (const form of command.usage) expect(words(text)).toContain(words(form))
    expect(text.split('\n').filter((line) => line.length > 80)).toEqual([])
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
    expect(result.stderr).toBe(
      'Unknown command "frobnicate".\nNext: run wl --help to see every command.\n',
    )
  })

  it('starts without the HTTP client of Node.js, which almost no command needs', () => {
    // Every call of an agent pays for what is loaded here (#624).
    const told = `data:text/javascript,process.on('exit',()=>console.log(process.moduleLoadList.join()))`
    const { stdout } = spawnSync(process.execPath, ['--import', told, 'dist/wl.mjs', '--version'], {
      encoding: 'utf8',
    })
    expect(stdout).toContain('NativeModule fs')
    expect(stdout).not.toMatch(/undici|NativeModule _http_server|NativeModule sqlite/)
  })

  it('starts with a node shebang so it can be installed as a bin', () => {
    expect(readFileSync('dist/wl.mjs', 'utf8').startsWith('#!/usr/bin/env node\n')).toBe(true)
  })
})
