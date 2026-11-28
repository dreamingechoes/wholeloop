import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { EXIT } from '../../src/cli/errors.js'
import { helpText, run } from '../../src/cli/run.js'
import { memoryIo } from '../helpers/io.js'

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

  it('exits with code 2 on an unknown command', () => {
    const result = binary('frobnicate')
    expect(result.status).toBe(2)
    expect(result.stderr).toBe('Unknown command "frobnicate". Run wl --help.\n')
  })

  it('starts with a node shebang so it can be installed as a bin', () => {
    expect(readFileSync('dist/wl.mjs', 'utf8').startsWith('#!/usr/bin/env node\n')).toBe(true)
  })
})
