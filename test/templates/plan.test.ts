// A plan follows the template that was in force when it started (#468).
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { workFolder } from '../../src/workspace/paths.js'
import { SLUG, SPEC } from '../helpers/flow.js'
import { FILES, person, usedRepository } from '../helpers/own-folder.js'

const TEMPLATE = `# <Title>

## Goal
## Security
<!-- Who can reach the new data? -->

## Acceptance criteria
## Checks
`
const PRD = `# <Title>

## Problem
## Goal
## Budget
<!-- Who pays? -->

## Acceptance
## Slices
`

async function planned(kind: 'spec' | 'prd' = 'spec') {
  const who = person()
  const [file, text] = kind === 'spec' ? ['spec.md', TEMPLATE] : ['prd.md', PRD]
  const repo = await usedRepository(who, { ...FILES, [`docs/${file}`]: text })
  await who.wl(repo, 'config', 'set', `${kind}-template`, `docs/${file}`)
  const attempt = async (...args: string[]) => {
    const io = who.io(repo)
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  return { who, repo, original: join(repo, 'docs', file), attempt }
}

it('names what the template asks, whatever happens to the original during the plan', async () => {
  const { who, repo, original, attempt } = await planned()
  const started = await attempt('plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces')
  const folder = who.here(() => workFolder(repo, SLUG))
  const copy = join(folder, 'template.md')
  expect(started.out.split('\n')[2]).toBe(`Template: ${copy}`)
  expect(readFileSync(copy, 'utf8')).toBe(TEMPLATE)
  // Neither the original nor the copy decides any more.
  writeFileSync(original, TEMPLATE.replace('## Security', '## Privacy'))
  rmSync(copy)

  const spec = join(folder, 'spec.md')
  writeFileSync(spec, SPEC)
  const problem = 'Security is missing. The template asks for it'
  expect((await attempt('plan', 'check', SLUG)).err).toContain(problem)
  const refused = await attempt('plan', 'approve', SLUG)
  expect(refused.code).toBe(3)
  expect(refused.err).toContain(problem)
  expect(refused.err).not.toContain('Privacy')
  writeFileSync(spec, `${SPEC}\n## Security\nN/A — titles are public already.\n`)
  expect((await attempt('plan', 'approve', SLUG)).code).toBe(0)
})

it('writes the PRD skeleton in the shape of the template and asks for its sections', async () => {
  const { who, repo, attempt } = await planned('prd')
  const args = ['plan', 'start', 'faster-signup-form', '--type', 'initiative', 'Faster signups.']
  const started = JSON.parse((await attempt(...args, '--json')).out)
  expect(started.template).toBe(
    join(
      who.here(() => workFolder(repo, 'faster-signup-form')),
      'template.md',
    ),
  )
  const slices = [
    '- [ ] shorten-signup-form (feat): Ask for less.\n  Covers: acceptance 1',
    '- [ ] explain-next-step (feat): Say what happens next.\n  Covers: acceptance 2',
  ].join('\n')
  const filled = (budget: string) => `# Faster signups

## Problem
People leave the form.

## Goal
Faster signups.

## Budget
<!-- Who pays? -->
${budget}

## Acceptance
1. The form asks for less.
2. The page says what happens next.

## Slices
${slices}
`
  writeFileSync(started.initiative, filled(''))
  const refused = await attempt('plan', 'approve', 'faster-signup-form')
  expect(refused.code).toBe(3)
  // The sections that this template leaves out are not asked for.
  expect(refused.err.split('\n').filter((line) => line.startsWith('- '))).toEqual([
    '- Budget is empty. The template asks for it: fill it in, or answer N/A — <reason>.',
  ])
  writeFileSync(started.initiative, filled('The signup team, until March.'))
  const approved = await attempt('plan', 'approve', 'faster-signup-form')
  expect(approved.code, approved.err).toBe(0)
})

it('stops before it creates anything when the template cannot be used', async () => {
  const { who, repo, original, attempt } = await planned()
  writeFileSync(original, '## Goal\n')
  const start = ['plan', 'start', SLUG, '--type', 'fix', 'Collapse spaces']
  const broken = await attempt(...start)
  expect(broken).toMatchObject({ code: 3 })
  expect(broken.err).toBe(
    'The spec template docs/spec.md cannot be used: it has no ## Acceptance criteria, ## Checks, which wl reads.\nNext: ask the person to correct the file, or choose another with wl config set spec-template <path>. The value built-in goes back to the built-in one.',
  )
  rmSync(original)
  expect((await attempt(...start)).err).toContain('it is missing or cannot be read')
  expect(existsSync(who.here(() => workFolder(repo, SLUG)))).toBe(false)
  expect((await attempt('doctor')).out).toMatch(/✗ spec template.*docs\/spec\.md cannot be used/)

  await who.wl(repo, 'config', 'set', 'spec-template', 'built-in')
  expect((await attempt(...start)).out).not.toContain('Template:')
})
