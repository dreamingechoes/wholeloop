// The person's folder, the names inside it and the scripts that criteria look for there (#463).
import { mkdirSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { withScriptPaths } from '../../src/plan/scripts.js'
import { projectsRoot, storeRoot, withLocationEnv } from '../../src/state/location.js'
import { movedPath, repositoryName } from '../../src/state/repositories.js'
import { projectDir, shownPath } from '../../src/workspace/paths.js'
import { tempDir } from '../helpers/temp.js'

describe('the folder of the projects', () => {
  it.each([
    ['the home of macOS', { HOME: '/Users/someone' }, '/Users/someone/.wholeloop/projects'],
    ['the home of Linux', { HOME: '/home/someone' }, '/home/someone/.wholeloop/projects'],
    ['a profile folder', { USERPROFILE: '/home/other' }, '/home/other/.wholeloop/projects'],
    ['a store of its own', { HOME: '/home/a', WHOLELOOP_HOME: '/data/wl' }, '/data/wl/projects'],
    [
      'a folder of its own',
      { HOME: '/home/a', WHOLELOOP_HOME: '/data/wl', WHOLELOOP_PROJECTS: '/disk/my projects' },
      '/disk/my projects',
    ],
  ])('follows %s', (_name, env, expected) => {
    expect(projectsRoot(env)).toBe(expected)
  })

  it.each(['darwin', 'linux'] as const)('is never inside the store on %s', (platform) => {
    const env = { HOME: '/home/a' }
    expect(projectsRoot(env).startsWith(storeRoot(env, platform))).toBe(false)
    expect(storeRoot(env, platform).startsWith(projectsRoot(env))).toBe(false)
  })

  it('says what to set when there is no home', () => {
    expect(() => projectsRoot({})).toThrow('set WHOLELOOP_PROJECTS')
  })

  it('gives each clone a folder of its own, with a readable name', () => {
    const real = tempDir()
    mkdirSync(join(real, 'my folder'))
    symlinkSync(join(real, 'my folder'), join(real, 'link'))
    const env = { WHOLELOOP_HOME: join(real, 'store'), WHOLELOOP_PROJECTS: join(real, 'link') }
    const [one, two, odd] = ['/a/blog', '/b/blog', '/c/my blög'].map((root) =>
      withLocationEnv(env, () => projectDir(root)),
    )
    expect(one).toMatch(/\/my folder\/blog-[0-9a-f]{10}$/)
    expect(two).toMatch(/\/my folder\/blog-[0-9a-f]{10}$/)
    expect(one).not.toBe(two)
    expect(odd).toMatch(/\/my folder\/my-bl-g-[0-9a-f]{10}$/)
  })
})

describe('a repository that moved', () => {
  const moves = [
    { from: '/a', to: '/b', at: '2026-02-01T00:00:00Z' },
    { from: '/b', to: '/c', at: '2026-04-01T00:00:00Z' },
  ]
  it.each([
    ['/a', '2026-01-01T00:00:00Z', '/c'],
    ['/a', '2026-03-01T00:00:00Z', '/a'],
    ['/b', '2026-03-01T00:00:00Z', '/c'],
    ['/b', '2026-05-01T00:00:00Z', '/b'],
    ['/c', '2026-05-01T00:00:00Z', '/c'],
  ])('finds what %s recorded on %s at %s', (path, at, expected) => {
    expect(movedPath(moves, path, at)).toBe(expected)
  })
  it('keeps its name, and gives another one to whoever takes its old path', () => {
    expect(repositoryName(moves, '/c')).toBe('/a')
    const names = ['/a', '/b', '/c'].map((path) => repositoryName(moves, path))
    expect(new Set(names).size).toBe(3)
  })
})

describe('a script named by a criterion', () => {
  const folderOf = (slug: string) => (slug === 'trim' ? "/my folder's/trim" : null)
  it.each([
    ['sh .wholeloop/work/trim/check.sh', "sh /my\\ folder\\'s/trim/check.sh"],
    ['./.wholeloop/work/trim/check.sh a', "/my\\ folder\\'s/trim/check.sh a"],
    ['node ".wholeloop/work/trim/a.mjs" x', 'node "/my folder\'s/trim/a.mjs" x'],
    ["node '.wholeloop/work/trim/a.mjs' x", "node '/my folder'\\''s/trim/a.mjs' x"],
    ['FILE=.wholeloop/work/trim/a cat', "FILE=/my\\ folder\\'s/trim/a cat"],
    [
      'a .wholeloop/work/trim/a && b .wholeloop/work/trim/b',
      "a /my\\ folder\\'s/trim/a && b /my\\ folder\\'s/trim/b",
    ],
    ['sh .wholeloop/work/other/check.sh', 'sh .wholeloop/work/other/check.sh'],
    ['sh other/.wholeloop/work/trim/check.sh', 'sh other/.wholeloop/work/trim/check.sh'],
    ['echo "a \\" .wholeloop/work/trim/a"', 'echo "a \\" /my folder\'s/trim/a"'],
    ['ls .wholeloop/work/trim', 'ls .wholeloop/work/trim'],
  ])('is found from %s', (command, expected) => {
    expect(withScriptPaths(command, folderOf)).toBe(expected)
  })
})

it.each([
  ['/repo', '/repo/.wholeloop/work/a/spec.md', '.wholeloop/work/a/spec.md'],
  ['/repo', '/projects/repo-1/work/a/spec.md', '/projects/repo-1/work/a/spec.md'],
  ['/repo/src', '/repo/.wholeloop/work/a/spec.md', '/repo/.wholeloop/work/a/spec.md'],
])('prints from %s the path %s as %s', (cwd, path, expected) => {
  expect(shownPath(cwd, path)).toBe(expected)
})
