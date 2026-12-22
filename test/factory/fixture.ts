// All factory tests share the same isolated native client and tracker fixture.
import { readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { prepareFixture } from '../../measure/smoke/fixture.js'
import { run } from '../../src/cli/run.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir } from '../helpers/temp.js'

export function fixture() {
  const bin = tempDir()
  writeExecutable(join(bin, 'opencode'), readFileSync('test/fixtures/run/opencode.mjs', 'utf8'))
  // The scripted person answers in a fixture terminal, even when the gate runs inside a client.
  writeExecutable(join(bin, 'ps'), '#!/bin/sh\nprintf "1 login\\n"\n')
  const project = prepareFixture(
    process.cwd(),
    tempDir(),
    'opencode',
    undefined,
    join(process.cwd(), 'dist', 'wl.mjs'),
  )
  const log = join(bin, 'turns')
  project.env.PATH = `${bin}${delimiter}${project.env.PATH}`
  project.env.WL_TEST_RUN_LOG = log
  // The actual native turn still runs the compiled CLI. Dispatch the controller in-process
  // so its repeated setup and resume calls avoid extra Node startup in the gate.
  return {
    ...project,
    log,
    async scripted(...args: string[]) {
      const io = memoryIo(project.project, project.env)
      const code = await run(args, io)
      if (code !== 0) throw new Error(io.stderr.join('\n') || io.stdout.join('\n'))
      return io.stdout.join('\n').trim()
    },
    async command(args: string[]) {
      const io = memoryIo(project.project, project.env)
      const code = await run(args, io)
      return { code, output: io.stdout.join('\n') }
    },
  }
}
