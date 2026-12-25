// Linked fixture commands must behave like private copies: own folder, own replacement.
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { run, tempDir } from '../helpers/temp.js'

const FOLDER = '#!/bin/sh\nprintf "%s" "$(dirname "$0")"\n'

afterEach(() => {
  vi.unstubAllEnvs()
})

it('shares one read-only script between fixtures that each see their own folder', () => {
  const commands = [tempDir(), tempDir()].map((folder) => join(folder, 'where'))
  for (const command of commands) writeExecutable(command, FOLDER)
  const [first = '', second = ''] = commands
  expect(realpathSync(first)).toBe(realpathSync(second))
  expect(commands.map((command) => run('.', command, []))).toEqual(
    commands.map((command) => command.replace('/where', '')),
  )
  // A privileged user can write to a read-only file, so the refusal only shows without one.
  if (process.getuid?.() !== 0) expect(() => writeFileSync(first, 'changed')).toThrow('EACCES')
  writeExecutable(first, '#!/bin/sh\nprintf replaced\n')
  expect(run('.', first, [])).toBe('replaced')
  expect(readFileSync(second, 'utf8')).toBe(FOLDER)
})

it('writes an ordinary file outside the test run', () => {
  vi.stubEnv('WHOLELOOP_TEST_REPO_SEEDS', '')
  const command = join(tempDir(), 'where')
  writeExecutable(command, FOLDER)
  expect(realpathSync(command)).toBe(command)
  expect(run('.', command, [])).toBe(command.replace('/where', ''))
})
