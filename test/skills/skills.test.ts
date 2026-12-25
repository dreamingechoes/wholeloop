// Skills are read by every client, so they stay short, client-neutral and allowlistable (#4, #12).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'

const clientIds = new Set([...Object.keys(ADAPTERS), 'cursor', 'copilot', 'gemini', 'opencode'])
const clientName = new RegExp(`\\b(${[...clientIds].join('|')})\\b`, 'i')
const names = existsSync('skills') ? readdirSync('skills') : []
const refusalRule =
  'When a command is refused, ask the person for the exact command, explain why, and wait without ' +
  'designing around it or using a local binary, `npx`, `npm exec`, a package script, an interpreter, ' +
  'a code-execution tool, a check script, a subagent, a web API or another `wl` call to do the same work.'

it('keeps client names out of the core', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((file) =>
    file.endsWith('.ts'),
  )
  for (const file of files)
    expect(readFileSync(join('src', file), 'utf8'), file).not.toMatch(clientName)
})

const LINES: Record<string, number> = { short: 50, detailed: 300 }
// Handed out by wl to the model of a step, so they have the same rules without a skill around them.
const guides = readdirSync('guides').flatMap((name) =>
  readdirSync(join('guides', name)).map((file) => [name, file] as const),
)
it.each(guides)('keeps guides/%s/%s short and client-neutral', (name, file) => {
  const guide = readFileSync(join('guides', name, file), 'utf8')
  expect(guide.trimEnd().split('\n').length).toBeLessThanOrEqual(LINES[name] ?? 150)
  expect(guide).not.toMatch(clientName)
})

// What every guide of wl asks for, however short it is (#584). The candidates keep it too, so that a
// measurement compares how a guide says it and not whether it does.
const BAR = {
  'the repository goes first': [/repository (comes|goes) first/i, ['plan', 'build']],
  'a test that fails without the change': [/fails? without the change/i, ['plan', 'build']],
  'reuse before repeating': [/reuse before/i, ['build']],
  'no test weakened': [/never weaken/i, ['build']],
} as const
const written = ['guides', 'measure/guides/candidates'].flatMap((folder) =>
  readdirSync(folder).map((name) => join(folder, name)),
)
it.each(written)('keeps the common bar in %s', (folder) => {
  for (const [point, [words, steps]] of Object.entries(BAR))
    for (const step of steps) {
      const own = readFileSync(join(folder, `${step}.md`), 'utf8')
      const base = own.includes('extends: standard')
        ? readFileSync(join('guides', 'standard', `${step}.md`), 'utf8')
        : ''
      expect(`${base}\n${own}`, `${step}: ${point}`).toMatch(words)
    }
})

describe.each(names)('skill %s', (name) => {
  const text = readFileSync(join('skills', name, 'SKILL.md'), 'utf8')

  it('has name and description front matter matching its folder', () => {
    const front = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? ''
    expect(front).toMatch(new RegExp(`^name: ${name}$`, 'm'))
    expect(front).toMatch(/^description: .{20,}$/m)
  })

  it('stays within its lines', () => {
    // Opening a page is one step, and everybody who opens it pays for reading how (#602).
    const limit = name === 'wl-view' ? 29 : 80
    expect(text.trimEnd().split('\n').length).toBeLessThanOrEqual(limit)
  })

  it('uses the same refusal rule in every step', () => {
    expect(text.replace(/\s+/g, ' ')).toContain(refusalRule)
  })

  it('names no client', () => {
    expect(text).not.toMatch(clientName)
  })

  // Guides load only at the step that needs them, so each has its own budget (#35).
  const references = existsSync(join('skills', name, 'references'))
    ? readdirSync(join('skills', name, 'references'))
    : []
  it.each(references)(
    'keeps references/%s within 150 lines, client-neutral, and points to it',
    (file) => {
      const guide = readFileSync(join('skills', name, 'references', file), 'utf8')
      expect(guide.trimEnd().split('\n').length).toBeLessThanOrEqual(150)
      expect(guide).not.toMatch(clientName)
      expect(text).toContain(`references/${file}`)
    },
  )

  it('only uses plain wl commands that one permission rule covers', () => {
    const commands = [...text.matchAll(/`(wl [^`]+)`/g)].map((match) => match[1] ?? '')
    expect(commands.length).toBeGreaterThan(0)
    for (const command of commands) expect(command).not.toMatch(/\||&&|;|<<|\$\(|^cd\b|=\S/)
  })
})
