// A factory leaves the proof of what it finished where the person said, without anybody asking (#685).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { parseProof } from '../../src/view/proof/file.js'
import { tempDir } from '../helpers/temp.js'
import { merging } from './merge-fixture.js'

it('leaves one file that says what the policy decided and that it merged the change', async () => {
  const f = await merging()
  const folder = join(tempDir(), 'proofs')
  await f.scripted('config', 'set', 'proof-folder', folder, '--user')
  await f.pass()
  await f.pass()
  await f.pass()
  const run = f.run()
  expect(run.policyMerge?.commit, f.stopped()).toBeTruthy()
  expect(readdirSync(folder)).toEqual([`${run.id}.html`])
  const read = parseProof(readFileSync(join(folder, `${run.id}.html`), 'utf8'))
  expect(read).toMatchObject({ whole: true, same: true })
  const { proof } = read ?? {}
  expect(proof?.recorded).toBe(run.updatedAt)
  expect(proof?.commit).toBe(run.commit)
  expect(proof?.checked).toBe(true)
  expect(proof?.decisions.map(({ step, by }) => `${step} ${by}`)).toEqual([
    'spec policy',
    // This repository asks for no approval of a result, so the policy had nothing to decide there.
    'result settings',
    'ready policy',
    'merge policy',
  ])
  // What it allowed was kept with the grant.
  for (const { by, allowed } of proof?.decisions ?? [])
    expect(allowed?.includes('merge')).toBe(by === 'policy' ? true : undefined)
  expect(proof?.left.outputs).toBeGreaterThan(0)
})
