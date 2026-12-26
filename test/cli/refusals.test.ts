// Every refusal ends with one next step (#33). CliError requires `next`, so the compiler rejects a
// refusal without one; these cases check how it reaches the person, in text and in JSON.
import { describe, expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const repo = () => {
  const dir = tempRepo({ 'package.json': JSON.stringify({ name: 'fixture' }) })
  const store = tempDir()
  return (args: string[]) => {
    const io = memoryIo(dir, { ...process.env, WHOLELOOP_HOME: store })
    return run(args, io).then((code) => ({ code, io }))
  }
}

describe('refusals', () => {
  it.each([
    [['check'], 3, 'No checks found.'],
    [['check', '--for', 'tidy-titles'], 3, 'No work named tidy-titles here.'],
    [['plan', 'start', 'Tidy titles'], 2, 'Name the work with 2 to 5 English words'],
    [['plan', 'approve', 'tidy-titles'], 3, 'No plan named tidy-titles here.'],
    [['plan', 'archive'], 2, 'Choose start, check, review, reserve, approve or publish.'],
    [['build', 'start', 'tidy-titles'], 3, 'No work named tidy-titles here.'],
    [['build', 'finish'], 2, 'Name the work by its slug.'],
    [['build', 'commit', 'tidy-titles', '--message', 'tidy'], 3, 'No work named tidy-titles here.'],
    [['build', 'rebase'], 2, 'Choose start, finish, commit, note, answer, unreproduced or remove.'],
    [['pr', 'tidy-titles'], 3, 'No work named tidy-titles here.'],
    [['config', 'add-check', 'Unit Tests', 'npm test'], 3, 'Name the check with lowercase'],
    [
      ['config', 'remove-check'],
      2,
      'Choose add-check, set, show, personal, copy-checks, bind, apply or detect.',
    ],
    [['install', 'nothing'], 2, 'Name a client:'],
    [['status', '--bogus'], 2, "Unknown option '--bogus'"],
  ])('%j ends with a next step', async (args, code, message) => {
    const result = await repo()(args)
    expect(result.code).toBe(code)
    const lines = result.io.stderr.join('\n').split('\n')
    expect(lines[0]).toContain(message)
    expect(lines.at(-1)).toMatch(/^Next: \S/)
  })

  it('prints one error object on stdout with --json', async () => {
    const { code, io } = await repo()(['plan', 'approve', 'tidy-titles', '--json'])
    expect(code).toBe(3)
    expect(io.stderr).toEqual([])
    expect(JSON.parse(io.stdout.join(''))).toEqual({
      schema: 'wholeloop/error@1',
      code: 3,
      message: 'No plan named tidy-titles here.',
      next: 'wl plan start tidy-titles "<idea>"',
    })
  })
})
