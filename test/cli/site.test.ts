// Every entry to research, framing and planning can use the configured production origin (#303).
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { isolatedClientEnv, memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const origin = 'https://site.example.invalid'

it.each([
  ['discover', []],
  ['frame', []],
  ['plan', []],
  ['plan', ['--type', 'initiative']],
] as const)('prints the configured site for %s start %j', async (command, flags) => {
  const repo = tempRepo()
  const store = tempDir()
  const io = () => memoryIo(repo, { ...isolatedClientEnv(), WHOLELOOP_HOME: store })
  const start = (slug: string) => [command, 'start', slug, ...flags, 'Inspect exports']

  const absentText = io()
  expect(await run(start('no-site'), absentText)).toBe(0)
  expect(absentText.stdout.join('\n')).not.toContain('Site:')
  const absentJson = io()
  expect(await run([...start('no-site-json'), '--json'], absentJson)).toBe(0)
  expect(JSON.parse(absentJson.stdout.join(''))).not.toHaveProperty('site')

  expect(await run(['config', 'set', 'site', `${origin}/`], io())).toBe(0)
  const shown = io()
  expect(await run(start('with-site'), shown)).toBe(0)
  expect(shown.stdout.join('\n').split('\n')).toContain(`Site: ${origin}`)
  const json = io()
  expect(await run([...start('with-site-json'), '--json'], json)).toBe(0)
  expect(JSON.parse(json.stdout.join('')).site).toBe(origin)
})
