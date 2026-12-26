// The flag that a Ruby application keeps, through its recipe (#689). The library has no condition for a
// change, so the recipe looks just before it. A stand-in of the library keeps the percentage in a file.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { flagChange } from '../../src/rollout/exposure.js'
import { runCommand } from '../../src/shared/process.js'
import { tempDir } from '../helpers/temp.js'

const recipe = JSON.parse(readFileSync(join('recipes', 'flipper-exposure', 'recipe.json'), 'utf8'))
const { change } = recipe.bindings['flag.checkout'] as { change: string }
const ruby = spawnSync('ruby', ['-e', 'puts 1'], { encoding: 'utf8' }).stdout === '1\n'

it('says in its note who looks where the flag is', () => {
  expect(recipe.note).toContain('A moment is left between the two')
})

it.skipIf(!ruby).each([
  { now: 10, from: 10, to: 50, code: 0, ends: 50, says: '' },
  { now: 0, from: 10, to: 50, code: 3, ends: 0, says: 'The flag is at 0%, and not at 10%\n' },
  { now: 100, from: 50, to: 10, code: 0, ends: 10, says: '' },
  { now: 0, from: 50, to: 10, code: 3, ends: 0, says: 'The flag is at 0%, and not at 50%\n' },
])('goes from $now to $to, read at $from, with the code $code', async (one) => {
  const folder = tempDir()
  const file = join(folder, 'percentage')
  writeFileSync(file, String(one.now))
  writeFileSync(
    join(folder, 'flipper.rb'),
    `class Flag
  def percentage_of_actors_value
    File.read(ENV["FLAG"]).to_i
  end

  def enable_percentage_of_actors(value)
    File.write(ENV["FLAG"], value.to_s)
  end
end

module Flipper
  def self.[](_name)
    Flag.new
  end
end
`,
  )
  writeExecutable(join(folder, 'bundle'), `#!/bin/sh\nexec ruby -r "$FOLDER/flipper.rb" -e "$4"\n`)
  const result = await runCommand(flagChange('flag.checkout', one.to, { change }, one.from), {
    cwd: folder,
    env: {
      ...process.env,
      PATH: [folder, process.env.PATH].join(delimiter),
      FLAG: file,
      FOLDER: folder,
    },
    timeoutMs: 120_000,
  })
  expect([result.exitCode, result.output]).toEqual([one.code, one.says])
  expect(readFileSync(file, 'utf8')).toBe(String(one.ends))
})
