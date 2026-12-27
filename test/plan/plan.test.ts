import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NO_CHECKS } from '../../src/check/command.js'
import { run } from '../../src/cli/run.js'
import { formatIssue } from '../../src/plan/issue.js'
import { branchName, slugProblem } from '../../src/plan/naming.js'
import { approvalProblems, bodyHash, parseSpec, specTemplate } from '../../src/plan/spec.js'
import { specPath } from '../../src/plan/workspace.js'
import { readRun, readRunFile } from '../../src/state/store.js'
import { fakeGh } from '../helpers/flow.js'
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
- [ ] Existing behaviour is unchanged — checked by command "npm test"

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
  // A fake gh on PATH, so a plan with an issue never reaches the real one.
  const gh = fakeGh()
  const io = (extra: NodeJS.ProcessEnv = {}) =>
    memoryIo(repo, {
      WHOLELOOP_HOME: store,
      PATH: `${gh.bin}${delimiter}${process.env.PATH}`,
      ...extra,
    })
  return { repo, store, gh, io }
}

describe('names', () => {
  it.each([
    ['finance-tracker-cli', null],
    ['collapse-spaces', null],
    ['one-two-three-four-five', null],
    ['tracker', 'Name the work with 2 to 5 English words'],
    ['one-two-three-four-five-six', 'Name the work with 2 to 5 English words'],
    ['Finance-Tracker', 'Name the work with 2 to 5 English words'],
    ['quiero implementar', 'Name the work with 2 to 5 English words'],
    [`${'a'.repeat(20)}-${'b'.repeat(20)}`, 'Name the work with 2 to 5 English words'],
  ])('slug %j', (slug, problem) => {
    if (problem === null) expect(slugProblem(slug)).toBeNull()
    else expect(slugProblem(slug)).toContain(problem)
  })

  it.each([
    ['{type}/{issue}-{slug}', 42, 'feat/42-finance-tracker-cli'],
    ['{type}/{issue}-{slug}', null, 'feat/finance-tracker-cli'],
    ['{issue}/{slug}', null, 'finance-tracker-cli'],
    ['work/{type}-{slug}', 7, 'work/feat-finance-tracker-cli'],
  ])('branch pattern %s with issue %s', (pattern, issue, branch) => {
    expect(branchName(pattern, { slug: 'finance-tracker-cli', type: 'feat', issue })).toBe(branch)
  })
})

describe('wl plan start', () => {
  it.each([
    ['an aggregate check script', { check: 'node --test' }, ['Checks: check (npm run check)']],
    ['no checks', {}, NO_CHECKS.split('\n')],
  ])('lists the checks for a project with %s', async (_name, scripts, lines) => {
    const repo = tempRepo({ 'package.json': JSON.stringify({ scripts }) })
    const out = memoryIo(repo, { WHOLELOOP_HOME: tempDir() })
    expect(await run(['plan', 'start', 'tidy-titles', 'Tidy titles'], out)).toBe(0)
    expect(
      out.stdout
        .join('\n')
        .split('\n')
        .slice(3, 3 + lines.length),
    ).toEqual(lines)
  })

  it('reserves the spec folder in a self-ignoring folder and records plan.started', async () => {
    const { repo, store, io } = setup()
    const out = io()
    expect(
      await run(['plan', 'start', 'collapse-spaces-in-titles', 'Collapse spaces in titles'], out),
    ).toBe(0)
    // Only the folder exists: the agent writes the spec in one go from the skill's template.
    const file = specPath(repo, 'collapse-spaces-in-titles')
    expect(existsSync(join(file, '..'))).toBe(true)
    expect(existsSync(file)).toBe(false)
    expect(sh(repo, 'git', ['status', '--porcelain'])).toBe('')
    expect(out.stdout.join('\n').split('\n')).toEqual([
      'Spec: .wholeloop/work/collapse-spaces-in-titles/spec.md',
      'Guide: .wholeloop/work/collapse-spaces-in-titles/guide.md (standard)',
      'Branch: feat/collapse-spaces-in-titles',
      'Checks: test (npm run test)',
      'Rules: AGENTS.md',
      'Success: a feature is a change users notice, so propose a ## Success section saying how to tell after release whether it worked.',
      'Approvals: spec-and-result',
      'Budget: 10.0k output tokens; check with wl plan check collapse-spaces-in-titles',
      'Next: write the spec at that path, ask the person to approve it, then run wl plan approve collapse-spaces-in-titles',
    ])
    const [runId] = readdirRuns(store)
    expect(readRun(store, runId ?? '')[0]).toMatchObject({
      type: 'plan.started',
      slug: 'collapse-spaces-in-titles',
      idea: 'Collapse spaces in titles',
      workType: 'feat',
      issue: null,
      repo,
    })
  })

  it('prints the type, the issue and the branch with --json, following a configured pattern', async () => {
    const { repo, io } = setup()
    mkdirSync(join(repo, '.wholeloop'))
    writeFileSync(join(repo, '.wholeloop', 'config.json'), '{ "branch": "{issue}-{slug}" }')
    const out = io()
    const args = ['plan', 'start', 'tidy-titles', '--type', 'fix', '--issue', '42', 'Tidy titles']
    expect(await run([...args, '--json'], out)).toBe(0)
    const payload = JSON.parse(out.stdout.join(''))
    expect(payload).toMatchObject({
      schema: 'wholeloop/plan-start@1',
      slug: 'tidy-titles',
      type: 'fix',
      issue: 42,
      branch: '42-tidy-titles',
      spec: specPath(repo, 'tidy-titles'),
      guidance: 'AGENTS.md',
    })
    expect(payload.run).toMatch(/^tidy-titles-[0-9a-f]{6}$/)
  })

  it('reads the issue with gh and keeps it next to the spec and in the store', async () => {
    const { repo, store, gh, io } = setup()
    const issue = {
      number: 2,
      title: 'Show reading time in the list',
      body: '## Acceptance criteria\n- [ ] Reads "1 minute" or "N minutes"',
      labels: [{ name: 'enhancement' }],
    }
    const out = io({ FAKE_GH_ISSUE: JSON.stringify(issue) })
    expect(
      await run(['plan', 'start', 'list-reading-time', '--issue', '2', 'Reading time'], out),
    ).toBe(0)
    expect(out.stdout.join('\n')).toContain(
      'Issue: .wholeloop/work/list-reading-time/issue.md (#2, Show reading time in the list)',
    )
    const text = readFileSync(
      join(repo, '.wholeloop', 'work', 'list-reading-time', 'issue.md'),
      'utf8',
    )
    expect(text).toBe(formatIssue(issue))
    expect(text).toContain('Reads "1 minute" or "N minutes"')
    const [runId] = readdirRuns(store)
    expect(readRunFile(store, runId ?? '', 'issue.md')).toBe(text)
    expect(readFileSync(gh.log, 'utf8')).toContain(
      '["issue","view","2","--json","number,title,body,labels,url,author"]',
    )
  })

  it('still starts the plan when gh cannot read the issue, and says why', async () => {
    const { repo, io } = setup()
    const out = io({ FAKE_GH_ISSUE: 'fail' })
    expect(
      await run(['plan', 'start', 'list-reading-time', '--issue', '9', 'Reading time'], out),
    ).toBe(0)
    expect(out.stdout.join('\n')).toContain(
      'Issue: #9 could not be read: GraphQL: Could not resolve to an issue with the number of 9. Ask the person for its criteria, or plan from the idea.',
    )
    expect(existsSync(join(repo, '.wholeloop', 'work', 'list-reading-time', 'issue.md'))).toBe(
      false,
    )
  })

  it('refuses a slug that is already taken instead of renaming it', async () => {
    const { io } = setup()
    await run(['plan', 'start', 'tidy-titles', 'Tidy titles'], io())
    const out = io()
    expect(await run(['plan', 'start', 'tidy-titles', 'Tidy titles again'], out)).toBe(3)
    expect(out.stderr.join('')).toBe(
      'A spec named tidy-titles already exists at .wholeloop/work/tidy-titles.\nNext: choose another slug, or ask the person whether .wholeloop/work/tidy-titles can be removed because its work is finished.',
    )
  })

  it.each([
    [['plan', 'start', 'Tidy titles'], 'Name the work with 2 to 5 English words'],
    [['plan', 'start', 'tidy-titles'], 'Describe the idea in quotes after the slug.'],
    [['plan', 'start', 'tidy-titles', '--type', 'feature', 'Tidy'], 'The type must be one of'],
    [
      ['plan', 'start', 'tidy-titles', '--issue', 'abc', 'Tidy'],
      'The issue must be a positive number',
    ],
  ])('refuses %j as a usage error without creating anything', async (args, message) => {
    const { repo, io } = setup()
    const out = io()
    expect(await run(args, out)).toBe(2)
    expect(out.stderr.join('')).toContain(message)
    expect(existsSync(join(repo, '.wholeloop'))).toBe(false)
  })

  it('refuses outside a git repository and without an idea', async () => {
    expect(
      await run(
        ['plan', 'start', 'tidy-titles', 'x'],
        memoryIo(tempDir(), { WHOLELOOP_HOME: tempDir() }),
      ),
    ).toBe(3)
    expect(await run(['plan', 'start'], setup().io())).toBe(2)
  })
})

describe('wl plan approve', () => {
  const started = async () => {
    const context = setup()
    await run(
      ['plan', 'start', 'collapse-spaces-in-titles', 'Collapse spaces in titles'],
      context.io(),
    )
    return {
      ...context,
      slug: 'collapse-spaces-in-titles',
      file: specPath(context.repo, 'collapse-spaces-in-titles'),
    }
  }

  it('lists every problem with the untouched template at once', async () => {
    const { io, slug, file } = await started()
    // A plan can leave Success out, and its title is usually the first thing written.
    const untouched = specTemplate()
      .replace('<A short title>', 'Collapse spaces in titles')
      .replace(/## Success\n.*\n\n/, '')
    writeFileSync(file, untouched)
    const out = io()
    expect(await run(['plan', 'approve', slug], out)).toBe(3)
    expect(out.stderr.join('\n')).toBe(
      [
        'The spec cannot be approved yet:',
        '- Goal still contains a <placeholder>: "<One or two sentences: what changes for the user or the code.>". Text meant literally goes in backticks.',
        '- Acceptance criteria still contains a <placeholder>: "- [ ] <Observable result> — checked by <a test name, a command, or the person>". Text meant literally goes in backticks.',
        '- Checks still contains a <placeholder>: "<The commands that prove it, normally those wl check runs, plus any new test to add.>". Text meant literally goes in backticks.',
        `Next: fix each problem in the spec, show the person what changed, then run wl plan check ${slug}.`,
      ].join('\n'),
    )
  })

  it.each([
    [
      'a criterion without how it is checked',
      (s: string) => s.replace(' — checked by command "npm test"', ''),
      'Acceptance criterion 2 does not end with a recognised check',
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
      'an unknown type',
      (s: string) => s.replace('status: draft', 'type: feature\nstatus: draft'),
      'The type must be one of',
    ],
    [
      'a malformed issue',
      (s: string) => s.replace('status: draft', 'issue: #42\nstatus: draft'),
      'The issue must be a positive number',
    ],
    [
      'a Success section in prose, showing a checklist line',
      (s: string) =>
        s.replace('## Out of scope', '## Success\nReaders find the new page.\n\n## Out of scope'),
      'Success must be a checklist, one line per check, such as: - [ ] The new page answers — checked by command "curl -fsSL https://example.com/new-page".',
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
    expect(out.stdout).toEqual([
      `Approved by the person: ${slug}. Next: build it now with /wl-build ${slug}.`,
      expect.stringMatching(/^Usually: /),
    ])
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
    expect(again.stdout).toEqual([
      `${slug} is already approved. Next: build it now with /wl-build ${slug}.`,
    ])
  })

  it.each([
    ['spec', 'person', 'Approved by the person: '],
    ['spec-and-result', 'person', 'Approved by the person: '],
    ['none', 'agent', 'Approved '],
  ] as const)("records an approval under approvals %s as the %s's", async (level, by, text) => {
    const { store, io, slug, file } = await started()
    expect(await run(['config', 'set', 'approvals', level], io())).toBe(0)
    writeFileSync(file, ready(slug))
    const out = io()
    expect(await run(['plan', 'approve', slug, '--json'], out)).toBe(0)
    expect(JSON.parse(out.stdout.join(''))).toMatchObject({ approvedBy: by })
    const [runId = ''] = readdirRuns(store)
    expect(readRun(store, runId).at(-1)).toMatchObject({ type: 'plan.approved', by })
    const human = await started()
    expect(await run(['config', 'set', 'approvals', level], human.io())).toBe(0)
    writeFileSync(human.file, ready(human.slug))
    const said = human.io()
    expect(await run(['plan', 'approve', human.slug], said)).toBe(0)
    expect(said.stdout.join('')).toMatch(new RegExp(`^${text}${human.slug}\\.`))
  })

  it('lists the Success lines a rehearsal will not run, when the project has a site', async () => {
    const { io, slug, file } = await started()
    expect(await run(['config', 'set', 'site', 'https://example.com'], io())).toBe(0)
    writeFileSync(
      file,
      `${ready(slug)}
## Success
- [ ] Titles render collapsed — checked by command \`curl -fsS https://example.com/posts\`
- [ ] Titles read well — checked by the person
`,
    )
    const out = io()
    expect(await run(['plan', 'approve', slug], out)).toBe(0)
    expect(out.stdout.join('\n')).toContain(
      'Not rehearsed on the preview, so the person checks these after the merge unless the spec is changed:\n- Titles read well: checked by the person',
    )
    expect(out.stdout.join('\n')).not.toContain('- Titles render collapsed')
  })

  it('says nothing about rehearsal without a site, and lists nothing when every line will run', async () => {
    const plain = await started()
    writeFileSync(plain.file, ready(plain.slug))
    const silent = plain.io()
    expect(await run(['plan', 'approve', plain.slug, '--json'], silent)).toBe(0)
    expect(JSON.parse(silent.stdout.join(''))).not.toHaveProperty('notRehearsed')
    const sited = await started()
    expect(await run(['config', 'set', 'site', 'https://example.com'], sited.io())).toBe(0)
    writeFileSync(
      sited.file,
      `${ready(sited.slug)}
## Success
- [ ] Titles render collapsed — checked by command \`curl -fsS https://example.com/posts\`
`,
    )
    const json = sited.io()
    expect(await run(['plan', 'approve', sited.slug, '--json'], json)).toBe(0)
    expect(JSON.parse(json.stdout.join(''))).toMatchObject({ notRehearsed: [] })
  })

  it('leaves the build to the person with chain off', async () => {
    const { io, slug, file } = await started()
    expect(await run(['config', 'set', 'chain', 'off'], io())).toBe(0)
    writeFileSync(file, ready(slug))
    const out = io()
    expect(await run(['plan', 'approve', slug], out)).toBe(0)
    expect(out.stdout).toEqual([
      `Approved by the person: ${slug}. Next: /wl-build ${slug}`,
      expect.stringMatching(/^Usually: /),
    ])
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
      `The spec at ${file} is not written yet.\nNext: write the spec there, then run wl plan approve ${slug}.`,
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

describe('the Success reminder', () => {
  it.each([
    ['feat', true],
    ['fix', false],
    ['refactor', false],
  ])('is printed for %s: %s', async (type, shown) => {
    const { io } = setup()
    const out = io()
    expect(await run(['plan', 'start', 'trim-titles', '--type', type, 'Trim titles'], out)).toBe(0)
    expect(out.stdout.join('\n').includes('Success: a feature is a change users notice')).toBe(
      shown,
    )
    const json = io()
    expect(
      await run(['plan', 'start', 'trim-titles-again', '--type', type, 'Trim', '--json'], json),
    ).toBe(0)
    expect(JSON.parse(json.stdout.join('')).proposeSuccess).toBe(shown)
  })
})
