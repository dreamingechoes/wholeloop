// Skills are read by every client, so they stay short, client-neutral and allowlistable (#4, #12).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'

const clientIds = new Set([...Object.keys(ADAPTERS), 'cursor', 'copilot', 'gemini', 'opencode'])
const clientName = new RegExp(`\\b(${[...clientIds].join('|')})\\b`, 'i')
const names = existsSync('skills') ? readdirSync('skills') : []

it('keeps client names out of the core', () => {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((file) =>
    file.endsWith('.ts'),
  )
  for (const file of files)
    expect(readFileSync(join('src', file), 'utf8'), file).not.toMatch(clientName)
})

describe.each(names)('skill %s', (name) => {
  const text = readFileSync(join('skills', name, 'SKILL.md'), 'utf8')

  it('has name and description front matter matching its folder', () => {
    const front = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? ''
    expect(front).toMatch(new RegExp(`^name: ${name}$`, 'm'))
    expect(front).toMatch(/^description: .{20,}$/m)
  })

  it('stays within 80 lines', () => {
    expect(text.trimEnd().split('\n').length).toBeLessThanOrEqual(80)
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
