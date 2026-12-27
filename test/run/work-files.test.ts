// A headless turn works on copies of the plan's files, so what it needs goes in and what it made
// comes back.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import type { RunContext } from '../../src/build/context.js'
import { projectWorkFiles, restoreWorkFiles } from '../../src/run/work-files.js'
import { WORK_DIR, workFolder } from '../../src/workspace/paths.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const slug = 'trim-titles'
function prepared() {
  const root = tempRepo({ 'titles.js': '' })
  const work = tempDir()
  const own = workFolder(root, slug)
  mkdirSync(own, { recursive: true })
  for (const name of ['spec.md', 'rules.mjs', 'brief.md', 'last-failure.md'])
    writeFileSync(join(own, name), name)
  mkdirSync(join(work, dirname(WORK_DIR)))
  symlinkSync(dirname(own), join(work, WORK_DIR), 'dir')
  const context = { root, work, run: { slug } } as unknown as RunContext
  return { context, own, copies: join(work, WORK_DIR, slug), link: join(work, WORK_DIR) }
}

it('gives a turn the scripts of the plan and keeps the ones it writes', () => {
  const { context, own, copies, link } = prepared()
  const outside = join(tempDir(), 'outside.mjs')
  writeFileSync(outside, 'theirs')
  symlinkSync(outside, join(own, 'linked.mjs'))
  const restore = projectWorkFiles(context, false, undefined, { 'earlier-build.md': 'before' })
  expect(readdirSync(copies).sort()).toEqual(['earlier-build.md', 'rules.mjs', 'spec.md'])
  writeFileSync(join(copies, 'rules.mjs'), 'better')
  writeFileSync(join(copies, 'new.mjs'), 'new')
  writeFileSync(join(copies, 'linked.mjs'), 'ours')
  writeFileSync(join(copies, 'spec.md'), 'another spec')
  restore()
  expect(lstatSync(link).isSymbolicLink()).toBe(true)
  expect(readFileSync(join(own, 'rules.mjs'), 'utf8')).toBe('better')
  expect(readFileSync(join(own, 'new.mjs'), 'utf8')).toBe('new')
  // A build never changes the plan, a file outside the folder, or what only its turn needed.
  expect(readFileSync(join(own, 'spec.md'), 'utf8')).toBe('spec.md')
  expect(readFileSync(outside, 'utf8')).toBe('theirs')
  expect(existsSync(join(own, 'earlier-build.md'))).toBe(false)
})

it('keeps them too when the controller of the turn died', () => {
  const { context, own, copies, link } = prepared()
  projectWorkFiles(context, false)
  writeFileSync(join(copies, 'new.mjs'), 'new')
  expect(restoreWorkFiles(context, context.work, false)).toHaveLength(1)
  expect(lstatSync(link).isSymbolicLink()).toBe(true)
  expect(readFileSync(join(own, 'new.mjs'), 'utf8')).toBe('new')
})

it('shows a review its own folder and none of the scripts', () => {
  const { context, link } = prepared()
  const folder = join(tempDir(), 'review-1')
  mkdirSync(folder)
  writeFileSync(join(folder, 'change.diff'), 'diff')
  const restore = projectWorkFiles(context, false, folder)
  expect(readdirSync(link)).toEqual(['review-1'])
  restore()
})
