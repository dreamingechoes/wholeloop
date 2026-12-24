// Who started a command decides what it may do, so remembering it must never outlive the command.
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { run } from '../../src/cli/run.js'
import { ancestorNames, forgetAncestors } from '../../src/shared/ancestry.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir } from '../helpers/temp.js'

const parents = (name: string) => {
  const bin = tempDir()
  const env = { PATH: `${bin}:${process.env.PATH}` }
  const become = (next: string) =>
    writeExecutable(join(bin, 'ps'), `#!/bin/sh\nprintf "0 ${next}\\n"\n`)
  become(name)
  return { env, become }
}

it('asks once for the parents of a command, and again for the next command', async () => {
  const { env, become } = parents('/bin/login')
  forgetAncestors()
  expect([...ancestorNames(env)]).toEqual(['login'])
  become('agent')
  expect([...ancestorNames(env)]).toEqual(['login'])
  await run(['--version'], memoryIo(tempDir()))
  expect([...ancestorNames(env)]).toEqual(['agent'])
})

it('keeps the answers of two environments apart', () => {
  forgetAncestors()
  expect([...ancestorNames(parents('one').env)]).toEqual(['one'])
  expect([...ancestorNames(parents('two').env)]).toEqual(['two'])
})
