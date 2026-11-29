import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NO_CHECKS } from '../../src/check/command.js'
import { run } from '../../src/cli/run.js'
import { approvalProblems, bodyHash, parseSpec, slugify, template } from '../../src/plan/spec.js'
import { specPath } from '../../src/plan/workspace.js'
import { readRun, readRunFile } from '../../src/state/store.js'
import { memoryIo } from '../helpers/io.js'
import { run as sh, tempDir, tempRepo } from '../helpers/temp.js'

const ready = (slug: string) => `---
slug: ${slug}
status: draft
---
# Collapse spaces in titles

## Goal
Titles never contain repeated spaces.

## Context
Titles are trimmed but inner spaces are kept.

## Acceptance criteria
- [ ] 'a  b' becomes 'a b' — checked by test "collapses spaces"
- [ ] Existing behaviour is unchanged — checked by npm test

## Out of scope
- Tabs.

## Checks
npm test

## Open questions
`

const setup = () => {
  const repo = tempRepo({
    'package.json': JSON.stringify({ scripts: { test: 'node --test' } }),
    'AGENTS.md': '# rules\n',
  })
  const store = tempDir()
  return { repo, store, io: () => memoryIo(repo, { WHOLELOOP_HOME: store }) }
}

describe('slugs', () => {
  it.each([
    ['Collapse repeated spaces in titles', 'collapse-repeated-spaces-in-titles'],
    ['  Añadir exportación CSV!  ', 'anadir-exportacion-csv'],
    [
      'Make the dashboard load faster for people with very many projects',
      'make-the-dashboard-load-faster-for',
    ],
    ['!!!', 'work'],
  ])('%j becomes %s', (idea, slug) => {
    expect(slugify(idea)).toBe(slug)
    expect(slugify(idea).length).toBeLessThanOrEqual(40)
  })
})

describe('wl plan start', () => {
  it.each([
    ['an aggregate check script', { check: 'node --test' }, ['Checks: check (npm run check)']],
    ['no checks', {}, NO_CHECKS.split('\n')],
  ])('lists the checks for a project with %s', async (_name, scripts, lines) => {
    const repo = tempRepo({ 'package.json': JSON.stringify({ scripts }) })
    const out = memoryIo(repo, { WHOLELOOP_HOME: tempDir() })
    expect(await run(['plan', 'start', 'Tidy titles'], out)).toBe(0)
    expect(
      out.stdout
        .join('\n')
        .split('\n')
        .slice(1, 1 + lines.length),
    ).toEqual(lines)
  })

  it('reserves the spec folder in a self-ignoring folder and records plan.started', async () => {
    const { repo, store, io } = setup()
    const out = io()
    expect(await run(['plan', 'start', 'Collapse spaces in titles'], out)).toBe(0)
    // Only the folder exists: the agent writes the spec in one go from the skill's template.
    const file = specPath(repo, 'collapse-spaces-in-titles')
    expect(existsSync(join(file, '..'))).toBe(true)
    expect(existsSync(file)).toBe(false)
    expect(sh(repo, 'git', ['status', '--porcelain'])).toBe('')
    expect(out.stdout.join('\n').split('\n')).toEqual([
      'Spec: .wholeloop/work/collapse-spaces-in-titles/spec.md',
      'Checks: test (npm run test)',
      'Guidance: AGENTS.md',
      'Next: write the spec at that path, ask the person to approve it, then run wl plan approve collapse-spaces-in-titles',
    ])
    const [runId] = readdirRuns(store)
    expect(readRun(store, runId ?? '')[0]).toMatchObject({
      type: 'plan.started',
      slug: 'collapse-spaces-in-titles',
      repo,
    })
  })

  it('adds a suffix when the slug is taken', async () => {
    const { repo, io } = setup()
    await run(['plan', 'start', 'Tidy titles'], io())
    const out = io()
    await run(['plan', 'start', 'Tidy titles', '--json'], out)
    const payload = JSON.parse(out.stdout.join(''))
    expect(payload).toMatchObject({
      schema: 'wholeloop/plan-start@1',
      slug: 'tidy-titles-2',
      spec: specPath(repo, 'tidy-titles-2'),
      guidance: 'AGENTS.md',
    })
    expect(payload.run).toMatch(/^tidy-titles-2-[0-9a-f]{6}$/)
  })

  it('refuses outside a git repository and without an idea', async () => {
    expect(
      await run(['plan', 'start', 'x'], memoryIo(tempDir(), { WHOLELOOP_HOME: tempDir() })),
    ).toBe(3)
    expect(await run(['plan', 'start'], setup().io())).toBe(2)
  })
})

describe('wl plan approve', () => {
  const started = async () => {
    const context = setup()
    await run(['plan', 'start', 'Collapse spaces in titles'], context.io())
    return {
      ...context,
      slug: 'collapse-spaces-in-titles',
      file: specPath(context.repo, 'collapse-spaces-in-titles'),
    }
  }

  it('lists every problem with the untouched template at once', async () => {
    const { io, slug, file } = await started()
    writeFileSync(file, template(slug, 'Collapse spaces in titles'))
    const out = io()
    expect(await run(['plan', 'approve', slug], out)).toBe(3)
    expect(out.stderr.join('\n')).toBe(
      [
        'The spec cannot be approved yet:',
        '- Goal still contains a <placeholder>.',
        '- Acceptance criteria still contains a <placeholder>.',
        '- Checks still contains a <placeholder>.',
      ].join('\n'),
    )
  })

  it.each([
    [
      'a criterion without how it is checked',
      (s: string) => s.replace(' — checked by npm test', ''),
      'Acceptance criterion 2 does not say how it is checked',
    ],
    [
      'open questions left',
      (s: string) => s.replace('## Open questions\n', '## Open questions\nWhich locale?\n'),
      'Open questions must be resolved',
    ],
    [
      'an empty goal',
      (s: string) => s.replace('Titles never contain repeated spaces.', ''),
      'Goal is empty.',
    ],
    [
      'criteria that are not a checklist',
      (s: string) => s.replace(/- \[ \] /g, '* '),
      'must be a checklist',
    ],
  ])('refuses %s', (_name, change, message) => {
    expect(approvalProblems(parseSpec(change(ready('x')))).join('\n')).toContain(message)
  })

  it('approves a complete spec: front matter, event with hash and a copy in the store', async () => {
    const { store, io, slug, file } = await started()
    writeFileSync(file, ready(slug))
    const out = io()
    expect(await run(['plan', 'approve', slug], out)).toBe(0)
    expect(out.stdout).toEqual([`Approved ${slug}. Next: /wl-build ${slug}`])
    const text = readFileSync(file, 'utf8')
    expect(text).toMatch(
      /^---\nslug: collapse-spaces-in-titles\nstatus: approved\napproved: \d{4}-\d{2}-\d{2}\n---\n/,
    )
    const [runId = ''] = readdirRuns(store)
    const approval = readRun(store, runId).at(-1)
    expect(approval).toMatchObject({ type: 'plan.approved', hash: bodyHash(parseSpec(text)) })
    expect(readRunFile(store, runId, 'spec.md')).toBe(text)
    const again = io()
    expect(await run(['plan', 'approve', slug], again)).toBe(0)
    expect(again.stdout).toEqual([`${slug} is already approved. Next: /wl-build ${slug}`])
  })

  it('gives a different hash when the body changes, but not when only the front matter does', () => {
    const base = parseSpec(ready('x'))
    expect(bodyHash(parseSpec(ready('x').replace('status: draft', 'status: approved')))).toBe(
      bodyHash(base),
    )
    expect(bodyHash(parseSpec(ready('x').replace('Tabs.', 'Tabs and newlines.')))).not.toBe(
      bodyHash(base),
    )
  })

  it('asks for the spec when it has not been written yet', async () => {
    const { io, slug, file } = await started()
    const out = io()
    expect(await run(['plan', 'approve', slug], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      `Write the spec at ${file} first, then run wl plan approve ${slug}.`,
    )
  })

  it('keeps the skill template and the parser in step', () => {
    const skill = readFileSync(join('skills', 'wl-plan', 'SKILL.md'), 'utf8')
    for (const heading of [
      'Goal',
      'Context',
      'Acceptance criteria',
      'Out of scope',
      'Checks',
      'Open questions',
    ])
      expect(skill).toContain(`## ${heading}`)
  })

  it('refuses an unknown slug', async () => {
    const out = setup().io()
    expect(await run(['plan', 'approve', 'nope'], out)).toBe(3)
    expect(out.stderr.join('')).toContain('No plan named nope here.')
  })
})

function readdirRuns(store: string): string[] {
  return sh(store, 'ls', [join(store, 'runs')])
    .split('\n')
    .filter(Boolean)
}
