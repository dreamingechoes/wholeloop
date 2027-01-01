// A version that was installed from its file stays as it is, whatever is built in the clone beside it.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { cloneOf } from '../../src/shared/installed.js'
import { tempDir } from '../helpers/temp.js'

const prints = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((file) => `${file} ${createHash('sha256').update(readFileSync(file)).digest('hex')}`)

it('does not change when the clone beside it is built again', () => {
  const place = tempDir()
  const clone = join(place, 'clone')
  const prefix = join(place, 'installed')
  // The npm of this Node.js by its own folder: one that a version manager puts first needs the real home.
  const path = [dirname(process.execPath), process.env.PATH].join(delimiter)
  const env = { ...process.env, HOME: place, PATH: path, npm_config_cache: join(place, 'npm') }
  const run = (program: string, args: string[], cwd = clone) =>
    execFileSync(program, args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  run('git', ['clone', '--quiet', process.cwd(), clone], place)
  symlinkSync(join(process.cwd(), 'node_modules'), join(clone, 'node_modules'))
  run(process.execPath, ['scripts/build.mjs'])
  run(process.execPath, ['scripts/pack.mjs', place])
  const [packed = ''] = readdirSync(place).filter((name) => name.endsWith('.tgz'))
  // As the guide for contributors says it. Without a network, because the package has no dependencies.
  const options = ['--offline', '--no-audit', '--no-fund', '--prefix', prefix]
  run('npm', ['install', '--global', ...options, join(place, packed)], place)
  const wl = join(prefix, 'bin', 'wl')
  const version = run(wl, ['--version'])
  const before = prints(prefix)
  expect(before.length).toBeGreaterThan(100)

  const manifest = JSON.parse(readFileSync(join(clone, 'package.json'), 'utf8'))
  writeFileSync(join(clone, 'package.json'), JSON.stringify({ ...manifest, version: '9.9.9' }))
  run(process.execPath, ['scripts/build.mjs'])
  const built = join(clone, 'dist', 'wl.mjs')
  expect(run(process.execPath, [built, '--version']).trim()).toBe('9.9.9')
  expect(run(wl, ['--version'])).toBe(version)
  expect(prints(prefix)).toEqual(before)
  // That is the difference that wl doctor tells.
  expect(cloneOf(wl)).toBeNull()
  expect(cloneOf(built)).not.toBeNull()
})
