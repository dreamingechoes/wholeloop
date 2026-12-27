// The skills that explain how to change this repository (#719). They are for whoever works on it, so every
// client finds them here, and nobody receives them with wl.
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { brokenLinks } from '../../scripts/documentation.mjs'
import { SKILLS } from '../../src/install/skills.js'

const SOURCE = '.agents/skills'
const names = readdirSync(SOURCE).sort()
const PARTS = ['When to use it', 'Read first', 'Steps', 'Easy mistakes']
const { scripts, files } = JSON.parse(readFileSync('package.json', 'utf8')) as {
  scripts: Record<string, string>
  files: string[]
}

/** What each block for a shell asks to run, one command for each line. */
const commandsIn = (text: string) =>
  [...text.matchAll(/```sh\n([\s\S]*?)```/g)].flatMap(([, block = '']) => block.trim().split('\n'))

/** Why a command of a document would not run here, or null. */
function commandProblem(command: string): string | null {
  const [program, ...words] = command.split(' ')
  if (/[|;&<>$]/.test(command)) return 'is more than one plain command'
  if (program === 'npm' && words[0] === 'run')
    return scripts[words[1] ?? ''] ? null : 'names no script of the package'
  if (program === 'npx' && words[0] === 'vitest' && words[1] === 'run')
    return words.slice(2).find((path) => !existsSync(path))
      ? 'names a test that is not there'
      : null
  return 'is of a program that these skills do not use'
}

it('are the six that a maintainer needs, each with its part of the work', () => {
  expect(names).toEqual([
    'maintain-add-client',
    'maintain-add-host',
    'maintain-add-setting',
    'maintain-add-source',
    'maintain-change-records',
    'maintain-check-security',
  ])
})

describe.each(names)('%s', (name) => {
  const path = join(SOURCE, name, 'SKILL.md')
  const text = readFileSync(path, 'utf8')

  it('has its name, its description and its parts in order, in 80 lines', () => {
    expect(text).toMatch(new RegExp(`^---\nname: ${name}\ndescription: .{40,}\n---\n`))
    expect(text.trimEnd().split('\n').length).toBeLessThanOrEqual(80)
    const titles = [...text.matchAll(/^## (.+)$/gm)].map(([, title]) => title)
    const last = name === 'maintain-check-security' ? 'Tell it' : 'Prove it'
    expect(titles).toEqual([...PARTS, last])
  })

  it('names only files, tests and commands that are there', () => {
    expect(brokenLinks(process.cwd(), path, text)).toEqual([])
    for (const command of commandsIn(text)) expect(commandProblem(command), command).toBeNull()
    // Paths of what somebody has to write have a <name> in them.
    const paths = [...text.matchAll(/`((?:src|test|docs|adapters|recipes|schemas)\/[^`\s]+)`/g)]
    for (const [, one = ''] of paths)
      if (!one.includes('<')) expect(existsSync(one), one).toBe(true)
  })

  it('ends with the gate, or changes nothing', () => {
    if (name === 'maintain-check-security') expect(text).toContain('changes no file')
    else expect(commandsIn(text).at(-1)).toBe('npm run check')
  })
})

it.each([
  ['npm run check', null],
  ['npm run nothing', 'names no script of the package'],
  ['npx vitest run test/nothing', 'names a test that is not there'],
  ['npm run check | tail', 'is more than one plain command'],
  ['curl https://example.com', 'is of a program that these skills do not use'],
])('says what is wrong with "%s"', (command, problem) => {
  expect(commandProblem(command)).toBe(problem)
})

it('are written once, and every client that wl brings finds them', () => {
  // Two of them read .agents, and the other one its own folder, which is a link to it.
  expect(lstatSync('.claude/skills').isSymbolicLink()).toBe(true)
  expect(realpathSync('.claude/skills')).toBe(realpathSync(SOURCE))
})

it('are neither in the package nor in what wl installs', () => {
  // The test of the front page looks inside of the file that npm gets.
  expect(files.filter((path) => path.startsWith('.'))).toEqual([])
  const installed = Object.keys(SKILLS)
  expect(installed).toContain('wl-plan')
  expect(installed.filter((name) => name.startsWith('maintain-'))).toEqual([])
})
