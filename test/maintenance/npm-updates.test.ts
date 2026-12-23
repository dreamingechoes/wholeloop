// The bundled recipe turns what npm reports into proposals. A scripted npm stands for the registry.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { hasCriteria, writtenType } from '../../src/maintenance/items.js'
import { recordOf } from '../../src/maintenance/routines.js'
import { maintained } from './fixture.js'

const manifest = {
  name: 'fixture',
  dependencies: { titles: '^2.3.0', '@scope/spaces': '~1.0.2', exact: '3.0.0', local: '*' },
  devDependencies: { runner: '^4.0.0' },
}
const entry = (current: string | undefined, wanted: string, latest = wanted) => ({
  ...(current ? { current } : {}),
  wanted,
  latest,
  dependent: 'fixture',
})

async function reading(found: unknown, code: number) {
  const f = maintained({
    'package.json': JSON.stringify(manifest),
    'package-lock.json': '{"lockfileVersion":3}',
  })
  writeFileSync(
    join(f.bin, 'outdated.json'),
    typeof found === 'string' ? found : JSON.stringify(found),
  )
  writeExecutable(
    join(f.bin, 'npm'),
    `#!/bin/sh
[ "$*" = "outdated --json" ] || exit 9
cat "$(dirname "$0")/outdated.json"
exit ${code}
`,
  )
  const applied = await f.wl('config', 'apply', 'npm-updates')
  expect(applied.code, applied.err).toBe(0)
  const read = await f.wl('maintain', 'dependencies', '--json')
  return { f, read, routine: read.json().routines[0] }
}

it.each([
  ['a patch', { runner: entry('4.0.0', '4.0.3') }, ['runner-4.0.3']],
  ['a minor version', { titles: entry('2.3.0', '2.4.1', '2.4.1') }, ['titles-2.4.1']],
  [
    'the version before a major one',
    { titles: entry('2.3.0', '2.4.1', '3.0.0') },
    ['titles-2.4.1'],
  ],
  ['only a major one', { titles: entry('2.4.1', '2.4.1', '3.0.0') }, []],
  ['a scoped package', { '@scope/spaces': entry('1.0.2', '1.0.9') }, ['@scope/spaces-1.0.9']],
  [
    'a package in two places',
    { titles: [entry('2.3.0', '2.4.1'), entry('2.3.0', '2.4.1')] },
    ['titles-2.4.1'],
  ],
  ['a package that is not installed', { titles: entry(undefined, '2.4.1') }, ['titles-2.4.1']],
  [
    'a fixed version and any version',
    { exact: entry('3.0.0', '3.0.0', '3.1.0'), local: entry('1.0.0', '1.1.0') },
    [],
  ],
  ['a package of another project', { hidden: entry('1.0.0', '1.1.0') }, []],
])('reads %s', async (_name, found, expected) => {
  // npm ends with 1 when it reports something, which is not a failure.
  const { read, routine } = await reading(found, 1)
  expect(read.code, read.out).toBe(0)
  expect(routine.open.map(({ id }: { id: string }) => id)).toEqual(expected)
})

it('writes a proposal that a policy can take', async () => {
  const { f } = await reading({ titles: entry('2.3.0', '2.4.1', '3.0.0') }, 1)
  const item = recordOf(f.place, 'dependencies')?.items[0]
  expect(item?.title).toBe('Update titles to 2.4.1')
  expect(item?.body).toContain(
    '`titles` is at 2.3.0, and 2.4.1 is the newest version that `package.json` accepts with `^2.3.0`.',
  )
  expect(item?.body).toContain('Change its version in `package.json` to `^2.4.1` and nothing else.')
  expect(item?.body).toContain('checked by command "npm ls titles@^2.4.1"')
  expect(writtenType(item?.body ?? '')).toBe('chore')
  expect(hasCriteria(item?.body ?? '')).toBe(true)
})

it('has no proposal when everything is current, and says when npm failed', async () => {
  const current = await reading({}, 0)
  expect(current.read.code).toBe(0)
  expect(current.routine.open).toEqual([])
  for (const failure of [{ error: { code: 'ECONNREFUSED', summary: 'No registry.' } }, '']) {
    const failed = await reading(failure, 1)
    expect(failed.read.code).toBe(1)
    expect(failed.routine.problem).toBe('Its command failed with exit code 1.')
  }
})

it('is only suggested until somebody applies it', async () => {
  const f = maintained({ 'package.json': JSON.stringify(manifest), 'package-lock.json': '{}' })
  const detected = (await f.wl('config', 'detect', '--json')).json()
  expect(detected.proposals).toContainEqual(
    expect.objectContaining({
      recipe: 'npm-updates',
      evidence: ['package-lock.json in the repository'],
    }),
  )
  expect((await f.wl('maintain', '--json')).json().routines).toEqual([])
})
