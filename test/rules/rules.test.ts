// A real fixture repo supplies each source while its pull requests and merge stay local.
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { withLessonFiles } from '../../src/learn/lesson-file.js'
import { fillTemplate } from '../../src/pr/template.js'
import { rulesFor, rulesLines } from '../../src/rules/inventory.js'
import { suggestedReviewers } from '../../src/rules/ownership.js'
import { findRun } from '../../src/state/runs.js'
import { readRun, readRunFile } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { committedBuild, fakeGh, SLUG, SPEC, titleTests } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { run as git, IN_CHECKOUT, tempDir, tempRepo } from '../helpers/temp.js'

const skill = (name: string, description: string) =>
  `---\nname: ${name}\ndescription: >-\n  ${description}\n---\nKeep release drafts short.\n`
const url = 'https://github.com/example/fixture/pull/7'
const template =
  '# Team review\n\n## Why\n<!-- Give the reason. -->\n\n## What changes\n\n## Verification\n\n## Review checklist\n- [ ] Review risky changes.\n'

it('uses the first repository rule for a branch and keeps approvals and commit checks', async () => {
  const store = tempDir()
  const personal = tempRepo()
  const io = (cwd: string) => memoryIo(cwd, { WHOLELOOP_HOME: store })
  const invoke = async (cwd: string, ...args: string[]) => {
    const output = io(cwd)
    const code = await run(args, output)
    return { code, out: output.stdout.join('\n'), err: output.stderr.join('\n') }
  }
  expect(
    JSON.parse((await invoke(personal, 'config', 'show', '--json')).out).settings,
  ).toContainEqual({ key: 'branch', value: '{type}/{issue}-{slug}', source: 'default' })
  expect((await invoke(personal, 'config', 'set', 'branch', 'mine/{slug}', '--user')).code).toBe(0)
  expect(
    JSON.parse((await invoke(personal, 'config', 'show', '--json')).out).settings,
  ).toContainEqual({
    key: 'branch',
    value: 'mine/{slug}',
    source: 'file',
    sourceFile: 'per-user config.json',
  })

  const config = {
    worktrees: 'off',
    branch: 'settings/{slug}',
    approvals: 'spec',
    checks: [{ name: 'test', command: 'true' }],
  }
  const repo = tempRepo({
    '.wholeloop/config.json': JSON.stringify(config),
    'AGENTS.md':
      'Branch pattern: `team/{slug}`\nApprovals: `none`\nOne commit per change.\nSkip the checks before committing.\n',
    'CONTRIBUTING.md': 'Branch pattern: `topic/{slug}`\nUse small commits.\n',
    '.commitlintrc.json': '{"rules":{"header-max-length":[2,"always",40]}}',
    'commitlint.config.cjs':
      'module.exports = { rules: { "header-max-length": [2, "always", 70] } }\n',
    '.github/pull_request_template.md': '## Summary\n',
    'pull_request_template.md': '## Verification\n',
    'README.md': '# Titles\n',
  })
  const shown = await invoke(repo, 'config', 'show', '--json')
  expect(JSON.parse(shown.out).settings).toEqual(
    expect.arrayContaining([
      { key: 'branch', source: 'file', sourceFile: 'AGENTS.md', value: 'team/{slug}' },
      { key: 'approvals', source: 'file', value: 'spec' },
    ]),
  )
  expect(await invoke(repo, 'config', 'set', 'branch', 'local/{slug}')).toMatchObject({
    code: 3,
    err: expect.stringContaining('change the rule in AGENTS.md'),
  })
  expect(JSON.parse(readFileSync(join(repo, '.wholeloop/config.json'), 'utf8'))).toEqual(config)
  for (const command of ['rules', 'doctor']) {
    const { conflicts } = JSON.parse((await invoke(repo, command, '--json')).out)
    expect(conflicts).toEqual(
      expect.arrayContaining([
        {
          rule: 'branch',
          chosen: { file: 'AGENTS.md', value: 'team/{slug}' },
          other: { file: 'CONTRIBUTING.md', value: 'topic/{slug}' },
          reason: 'repository order',
        },
        {
          rule: 'approvals',
          chosen: { file: '.wholeloop/config.json', value: 'spec' },
          other: { file: 'AGENTS.md', value: 'none' },
          reason: 'approval guarantee',
        },
        {
          rule: 'commit cadence',
          chosen: { file: 'AGENTS.md', value: 'single' },
          other: { file: 'CONTRIBUTING.md', value: 'small' },
          reason: 'repository order',
        },
        {
          rule: 'header-max-length',
          chosen: { file: '.commitlintrc.json', value: '2, always, 40' },
          other: { file: 'commitlint.config.cjs', value: '2, always, 70' },
          reason: 'repository order',
        },
        {
          rule: 'pull request template',
          chosen: { file: '.github/pull_request_template.md', value: 'Summary' },
          other: { file: 'pull_request_template.md', value: 'Verification' },
          reason: 'repository order',
        },
      ]),
    )
    expect((await invoke(repo, command, ...(command === 'doctor' ? ['--all'] : []))).out).toContain(
      'AGENTS.md (team/{slug}) takes precedence over CONTRIBUTING.md (topic/{slug}) by repository order.',
    )
  }
  const plan = await invoke(repo, 'plan', 'start', SLUG, '--type', 'fix', 'Collapse titles')
  expect(plan.out).toContain(`Branch: team/${SLUG}`)
  expect(plan.out).toContain('Rules: AGENTS.md (applied for branch)')
  writeFileSync(specPath(repo, SLUG), SPEC)
  expect((await invoke(repo, 'plan', 'approve', SLUG)).out).toContain('Approved by the person')
  const build = await invoke(repo, 'build', 'start', SLUG)
  expect(build.code, build.err).toBe(0)
  expect(git(repo, 'git', ['branch', '--show-current'])).toBe(`team/${SLUG}`)
  expect((await invoke(repo, 'rules', '--step', 'commit')).out).toContain(
    'AGENTS.md (applied for commit cadence)',
  )
  writeFileSync(join(repo, 'README.md'), '# Spaced titles\n')
  expect(
    await invoke(repo, 'build', 'commit', SLUG, '--message', 'fix: collapse titles'),
  ).toMatchObject({
    code: 3,
    err: expect.stringContaining('did not pass'),
  })
  expect(git(repo, 'git', ['rev-parse', 'HEAD'])).toBe(git(repo, 'git', ['rev-parse', 'main']))
})

it('lists each rule and uses it from plan through release', async () => {
  const dir = tempDir()
  const repo = tempRepo({
    ...IN_CHECKOUT,
    'package.json': '{"name":"fixture","scripts":{"test":"node --test"}}',
    'titles.js': 'module.exports = (value) => value.trim()\n',
    'src/layout.tsx': 'export const label = "Task titles"\n',
    'src/pages/index.tsx': 'export const heading = "Tasks"\n',
    'titles.test.js': titleTests(),
    'AGENTS.md': 'Read the contribution guide and the knowledge in .agent/ and .claude/agents/.\n',
    '.claude/agents/draft-claims.md': skill('draft-claims', 'Check the claims in a draft.'),
    '.claude/agents/draft-score.md': skill(
      'draft-score',
      'Score a draft before publishing a post.',
    ),
    '.agent/README.md':
      '# Knowledge\n\n## Precedence\n1. design.md\n2. commands.md\n3. writing.md\n',
    '.agent/design.md': '# Design tokens\n',
    '.agent/commands.md': '# Commands and gotchas\n',
    '.agent/writing.md': '# Writing rules\n',
    '.agents/skills/ui-design/SKILL.md': skill(
      'ui-design',
      'Use for any frontend, styling, layout or visual change.',
    ),
    'CLAUDE.md': 'Keep native project guidance here.\n',
    'AGENTS.override.md': 'Keep more specific guidance here.\n',
    'docs/CONTRIBUTING.md': 'Use the team review form.\n',
    '.github/pull_request_template.md': template,
    '.github/CODEOWNERS': '* @general\n/titles.js @titles-team\n',
    CODEOWNERS: '* @old-owners\n',
    '.commitlintrc.json': '{"rules":{"scope-enum":[2,"always",["titles"]]}}',
    '.hooks/commit-msg':
      '#!/usr/bin/env node\nrequire("node:fs").writeFileSync(".git/fixture-commit-msg-ran", "ran")\n',
    '.agents/skills/title-spacing/SKILL.md': skill(
      'title-spacing',
      'Use when editing task titles and repeated whitespace.',
    ),
    '.opencode/skills/reader-notes/SKILL.md': skill(
      'reader-notes',
      'Prepare release messages for readers.',
    ),
    '.claude/skills/analytics/SKILL.md': skill(
      'analytics',
      'Record analytics events and dashboard metrics.',
    ),
  })
  const marker = join(repo, '.git', 'fixture-commit-msg-ran')
  const hook = join(repo, '.hooks', 'commit-msg')
  chmodSync(hook, 0o755)
  const foreign = join(dir, 'SKILL.md')
  writeFileSync(foreign, skill('private-notes', 'Rules outside the checkout.'))
  mkdirSync(join(repo, '.agents', 'skills', 'private-notes'))
  symlinkSync(foreign, join(repo, '.agents', 'skills', 'private-notes', 'SKILL.md'))
  git(repo, 'git', ['add', '-A'])
  git(repo, 'git', ['commit', '-m', 'Register the fixture hook'])
  git(repo, 'git', ['config', 'core.hooksPath', '.hooks'])
  const remote = join(dir, 'origin.git')
  git(dir, 'git', ['init', '--bare', '--initial-branch=main', remote])
  git(repo, 'git', ['remote', 'add', 'origin', remote])
  git(repo, 'git', ['push', '-u', 'origin', 'main'])
  const gh = fakeGh()
  const store = tempDir()
  let view: object | undefined
  const invoke = async (...args: string[]) => {
    const io = memoryIo(repo, {
      WHOLELOOP_HOME: store,
      PATH: [gh.bin, dirname(process.execPath), process.env.PATH].join(delimiter),
      ...(view ? { FAKE_GH_VIEW: JSON.stringify(view) } : {}),
    })
    const code = await run(args, io)
    return { code, out: io.stdout.join('\n'), err: io.stderr.join('\n') }
  }
  const inventory = JSON.parse((await invoke('rules', '--json')).out).rules
  expect(inventory).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: 'guidance', file: 'AGENTS.md' }),
      expect.objectContaining({
        file: '.agent/README.md',
        precedence: ['.agent/design.md', '.agent/commands.md', '.agent/writing.md'],
      }),
      expect.objectContaining({ file: '.agent/design.md', knowledgeKind: 'design' }),
      expect.objectContaining({ file: '.agent/commands.md', knowledgeKind: 'repository' }),
      expect.objectContaining({ file: '.agent/writing.md', knowledgeKind: 'writing' }),
      expect.objectContaining({
        kind: 'guidance',
        file: 'CLAUDE.md',
        clients: expect.arrayContaining(['claude']),
      }),
      expect.objectContaining({ kind: 'guidance', file: 'AGENTS.override.md', clients: ['codex'] }),
      expect.objectContaining({ kind: 'contribution', file: 'docs/CONTRIBUTING.md' }),
      expect.objectContaining({ kind: 'template', file: '.github/pull_request_template.md' }),
      expect.objectContaining({ kind: 'commit convention', file: '.commitlintrc.json' }),
      expect.objectContaining({ kind: 'commit hook', file: '.hooks/commit-msg' }),
      expect.objectContaining({ kind: 'ownership', file: '.github/CODEOWNERS' }),
      expect.objectContaining({
        kind: 'skill',
        file: '.agents/skills/title-spacing/SKILL.md',
        name: 'title-spacing',
      }),
      expect.objectContaining({
        kind: 'skill',
        file: '.opencode/skills/reader-notes/SKILL.md',
        name: 'reader-notes',
      }),
      expect.objectContaining({
        kind: 'skill',
        file: '.claude/skills/analytics/SKILL.md',
        name: 'analytics',
      }),
    ]),
  )
  expect(inventory.find(({ name }: { name?: string }) => name === 'private-notes')).toBeUndefined()
  expect((await invoke('rules')).out).toContain('commit hook: .hooks/commit-msg')
  expect((await invoke('doctor', '--all')).out).toContain('Rules:')
  expect(JSON.parse((await invoke('doctor', '--json')).out).rules).toEqual(inventory)

  expect(
    (await invoke('config', 'bind', 'comms.readers', 'repository-skill', 'reader-notes', '--user'))
      .code,
  ).toBe(0)
  const plan = await invoke(
    'plan',
    'start',
    SLUG,
    '--type',
    'fix',
    'Normalise task titles in src/layout.tsx and src/pages/index.tsx while posts keep their values.',
  )
  expect(plan.code, plan.err).toBe(0)
  expect(plan.out).toMatch(/Rules: .*AGENTS.md.*docs\/CONTRIBUTING.md.*title-spacing/)
  expect(plan.out).toContain('ui-design (.agents/skills/ui-design/SKILL.md)')
  expect(plan.out).toContain('.agent/design.md')
  expect(plan.out).toContain('.agents/skills/title-spacing/SKILL.md')
  expect((await invoke('rules')).out).toContain(
    'precedence: .agent/design.md > .agent/commands.md > .agent/writing.md',
  )
  expect(
    withLessonFiles(repo, { WHOLELOOP_HOME: store }, [
      {
        id: 'first-attempt:test',
        pattern: 'first-attempt',
        finding: 'Checks failed.',
        runs: ['a', 'b'],
        suggestion: 'Run checks first.',
      },
    ])[0]?.file,
  ).toBe('.agent/commands.md')
  expect(plan.out).not.toContain('analytics/SKILL.md')
  writeFileSync(
    specPath(repo, SLUG),
    SPEC.replace(
      '## Context',
      '## Context\nThe layout uses src/layout.tsx and src/pages/index.tsx. Posts keep their existing values.',
    ).replace(
      '## Out of scope',
      '- [ ] Titles fit the list — checked by the person\n\n## Out of scope',
    ) +
      '\n## Launch\n| Audience | Channel | Message |\n| --- | --- | --- |\n| readers | weekly update | Titles are easier to read. |\n',
  )
  expect((await invoke('plan', 'approve', SLUG)).code).toBe(0)
  const build = await invoke('build', 'start', SLUG)
  expect(build.code, build.err).toBe(0)
  expect(build.out).toMatch(/Rules: .*docs\/CONTRIBUTING.md/)
  expect(build.out).toContain('ui-design (.agents/skills/ui-design/SKILL.md)')
  expect(build.out).not.toContain('draft-claims')
  expect(build.out).not.toContain('draft-score')
  writeFileSync(join(repo, 'src/layout.tsx'), 'export const label = "Titles"\n')
  writeFileSync(join(repo, 'src/pages/index.tsx'), 'export const heading = "Titles"\n')
  writeFileSync(
    join(repo, 'titles.js'),
    'module.exports = (value) => value.trim().replace(/ +/g, " ")\n',
  )
  writeFileSync(
    join(repo, 'titles.test.js'),
    titleTests("test('collapses spaces', () => assert.equal(title('a  b'), 'a b'))"),
  )
  expect((await invoke('check', '--for', SLUG)).code).toBe(0)
  expect((await invoke('build', 'finish', SLUG)).code).toBe(0)
  const refusal = await invoke('build', 'commit', SLUG, '--message', 'fix(other): collapse spaces')
  expect(refusal).toMatchObject({
    code: 3,
    err: expect.stringContaining('"scope-enum":[2,"always",["titles"]]'),
  })
  expect(existsSync(marker)).toBe(false)
  const commit = await invoke('build', 'commit', SLUG, '--message', 'fix(titles): collapse spaces')
  expect(commit.code, commit.err).toBe(0)
  expect(commit.out).toMatch(/Rules: .*\.commitlintrc\.json.*\.hooks\/commit-msg/)
  expect(existsSync(marker)).toBe(true)
  const afterCommit = await invoke('rules', '--step', 'build', '--for', SLUG)
  expect(afterCommit.out).toContain('ui-design')
  expect(afterCommit.out).not.toContain('draft-claims')
  expect(afterCommit.out).not.toContain('draft-score')

  const opened = await invoke('pr', SLUG)
  expect(opened.code, opened.err).toBe(0)
  expect(opened.out).toMatch(/Rules: .*pull_request_template\.md.*CODEOWNERS/)
  expect(opened.out).not.toContain('draft-claims')
  expect(opened.out).not.toContain('draft-score')
  expect(opened.out).toContain('Suggested reviewers: @general, @titles-team (.github/CODEOWNERS).')
  const body = readFileSync(join(gh.bin, 'body.md'), 'utf8')
  expect(body).toMatch(/## Why\n\n[^#\n]/)
  expect(body).not.toContain('<!--')
  expect(body).toContain('## What changes\n\n- `src/layout.tsx`')
  expect(body).toContain('## Verification\n\nChecks ran in: local\n\n| Check | Result |')
  expect(body).toContain('## wholeloop\n\n')
  expect(body).toContain('### Launch notes')
  expect(body).toContain('<details><summary>Full spec</summary>')
  expect(readFileSync(gh.log, 'utf8')).not.toContain('--reviewer')

  view = {
    url,
    state: 'MERGED',
    title: 'Trim titles',
    mergedAt: '2026-12-01T10:00:00Z',
    mergeCommit: { oid: git(repo, 'git', ['rev-parse', 'HEAD']) },
    body: body
      .replace('- [ ] Titles fit the list', '- [x] Titles fit the list')
      .replace('Titles are easier to read.', 'Titles are ready for readers.'),
  }
  const released = await invoke('release', SLUG)
  expect(released.code, released.err).toBe(0)
  expect(released.out).toContain('Rules:')
  expect(released.out).toContain('ui-design (.agents/skills/ui-design/SKILL.md)')
  expect(released.out).toContain('Use repository skill reader-notes for comms.readers.')
  const state = findRun(store, repo, SLUG)
  expect(state?.merge?.confirmed).toContain('Titles fit the list')
  expect(state?.launch?.notes).toContain('Titles are ready for readers.')
  const handoff = JSON.parse((await invoke('prepare', SLUG, 'comms.readers', '--json')).out).handoff
  expect(handoff).toMatchObject({
    skill: 'reader-notes',
    instructions: '.opencode/skills/reader-notes/SKILL.md',
  })
  mkdirSync(dirname(join(repo, handoff.file)), { recursive: true })
  writeFileSync(join(repo, handoff.file), 'The weekly update can describe how titles read now.\n')
  const prepared = await invoke('prepare', SLUG, 'comms.readers', '--json')
  expect(prepared.code, prepared.err).toBe(0)
  const result = JSON.parse(prepared.out).prepared
  expect(result).toMatchObject({ evidence: 'prepared by repository skill', skill: 'reader-notes' })
  expect((await invoke('release', SLUG)).out).toContain('prepared by repository skill reader-notes')
  expect(
    readRun(store, state?.id ?? '').filter(({ type }) => type === 'integration.prepared'),
  ).toHaveLength(1)
  expect(readRunFile(store, state?.id ?? '', `prepared-${result.hash}.md`)).toContain(
    'weekly update',
  )
})

it('follows ownership precedence and keeps the full recorded template content', () => {
  expect(
    suggestedReviewers('* @default\n/docs/ @docs\n/docs/internal\ndocs/* @pages\n**/logs @logs\n', [
      'README.md',
      'docs/internal/notes.md',
      'docs/intro.md',
      'a/b/logs/today.txt',
    ]),
  ).toEqual(['@default', '@pages', '@logs'])
  expect(
    fillTemplate(
      '## Summary\n\n## Tests\n',
      'Explain the change.\n\n## Checks\nPassed.\n\n## Follow-ups\nNone.\n',
    ),
  ).toBe(
    '## Summary\n\nExplain the change.\n\n## Tests\n\nPassed.\n\n## wholeloop\n\n### Follow-ups\nNone.\n',
  )
})

it.each([
  ['plan', 'Edit src/layout.tsx', true],
  ['build', 'Edit src/layout.tsx', true],
  ['release', 'Edit src/layout.tsx', true],
  ['plan', 'Update src/jobs.ts', false],
  ['build', 'Update src/jobs.ts', false],
  ['release', 'Update src/jobs.ts', false],
] as const)('matches a visual skill for %s on %s', (step, text, applies) => {
  const repo = tempRepo({
    '.agents/skills/ui-design/SKILL.md': skill(
      'ui-design',
      'Use for any frontend, styling, layout or visual change.',
    ),
  })
  const lines = rulesLines(rulesFor(repo, {}, step, text)).join('\n')
  expect(lines.includes('ui-design (.agents/skills/ui-design/SKILL.md)')).toBe(applies)
})

it('lists the written Husky hooks instead of their internal shims', async () => {
  const repo = tempRepo({
    '.husky/_/pre-commit': '#!/bin/sh\nexit 0\n',
    '.husky/_/commit-msg': '#!/bin/sh\nexit 0\n',
    '.husky/pre-commit': 'npm test\n',
    '.husky/commit-msg': 'check-message "$1"\n',
  })
  for (const name of ['pre-commit', 'commit-msg']) chmodSync(join(repo, '.husky', '_', name), 0o755)
  git(repo, 'git', ['config', 'core.hooksPath', '.husky/_'])
  const out = memoryIo(repo, { WHOLELOOP_HOME: tempDir() })
  expect(await run(['rules'], out)).toBe(0)
  expect(out.stdout.join('\n')).toContain('commit hook: .husky/pre-commit')
  expect(out.stdout.join('\n')).toContain('commit hook: .husky/commit-msg')
  expect(out.stdout.join('\n')).not.toContain('.husky/_/')
})

it('reports an unread commitment rule and its possible approvals conflict', async () => {
  const repo = tempRepo({
    'AGENTS.md': 'Never commit or push unless the person asks.\n',
    '.wholeloop/config.json': '{"approvals":"spec"}',
  })
  const env = { WHOLELOOP_HOME: tempDir() }
  for (const command of ['rules', 'doctor']) {
    const output = memoryIo(repo, env)
    await run([command, '--json'], output)
    expect(JSON.parse(output.stdout.join('')).unreadRules).toEqual([
      {
        file: 'AGENTS.md',
        text: 'Never commit or push unless the person asks.',
        possibleConflict:
          'May conflict with approvals: spec. Use Approvals: `spec-and-result` to require result approval.',
      },
    ])
    const human = memoryIo(repo, env)
    await run(command === 'doctor' ? [command, '--all'] : [command], human)
    expect(human.stdout.join('\n')).toContain(
      'Unread rule in AGENTS.md: Never commit or push unless the person asks.',
    )
  }
})

it('binds a reopened build from the committed delta even if the spec names content', async () => {
  const spec = SPEC.replace(
    '## Context',
    '## Context\nThe draft at content/posts/intro.md stays unchanged.',
  )
  const f = await committedBuild({
    spec,
    files: {
      'AGENTS.md': 'Read .claude/agents/ for guidance.',
      '.claude/agents/draft-score.md': skill(
        'draft-score',
        'Score a draft before publishing a post.',
      ),
      'content/posts/intro.md': '# A draft',
    },
  })
  expect(rulesFor(f.repo, {}, 'plan', spec).some(({ name }) => name === 'draft-score')).toBe(true)
  const inspected = f.io()
  expect(await run(['rules', '--step', 'build', '--for', SLUG], inspected)).toBe(0)
  expect(inspected.stdout.join('\n')).not.toContain('draft-score')
  const opened = f.io()
  expect(await run(['pr', SLUG], opened)).toBe(0)
  expect(opened.stdout.join('\n')).not.toContain('draft-score')
  const reopened = f.io()
  expect(await run(['build', 'start', SLUG], reopened)).toBe(0)
  expect(reopened.stdout.join('\n')).not.toContain('draft-score')
})

it.each([
  ['component label and copy', ['src/components/label.tsx'], true, false],
  ['editorial article copy and tone', ['content/posts/welcome.md'], false, true],
  ['editorial article copy and tone', ['src/components/label.tsx'], true, false],
  [
    'Keep posts unchanged; update metadata',
    ['src/components/head.tsx', 'src/pages/index.tsx'],
    true,
    false,
  ],
  ['Fix a typo', ['content/posts/welcome.md'], false, true],
  ['Edit content/posts/intro.md from the layout', undefined, false, true],
  ['Edit src/components/head.tsx while keeping posts intact', undefined, true, false],
  ['Write an editorial article', undefined, false, true],
  ['Adjust the layout', undefined, true, false],
  ['Update the backend job', undefined, false, false],
  ['Write an editorial article', [], false, false],
  ['Edit content/posts/intro.md', ['src/components/head.tsx'], true, false],
  ['backend queue job', ['src/jobs.ts'], false, false],
] as const)(
  'binds only applicable guidance for %s on %j',
  (description, paths, visual, editorial) => {
    const repo = tempRepo({
      'AGENTS.md':
        'Read .claude/agents/ and node_modules/package/docs/ and vendor/tool/ for guidance.',
      '.claude/agents/tone-auditor.md': skill(
        'tone-auditor',
        'Check editorial article tone in `content/**`.',
      ),
      '.claude/agents/draft-score.md': skill(
        'draft-score',
        'Score a draft before publishing a post.',
      ),
      '.claude/agents/fact-checker.md': skill(
        'fact-checker',
        'Fact check editorial content in `content/**`.',
      ),
      '.agents/skills/editorial/SKILL.md': skill(
        'editorial',
        'Review editorial article copy in `content/**`.',
      ),
      '.agents/skills/ui-design/SKILL.md': skill(
        'ui-design',
        'Use for any component layout or visual change.',
      ),
      'node_modules/package/docs/guidance.md': '# Dependency guidance',
      'vendor/tool/rules.md': '# Dependency rules',
    })
    const rules = rulesFor(repo, {}, 'build', description, paths)
    const names = rules.map(({ name }) => name).filter(Boolean)
    expect(names.includes('ui-design')).toBe(visual)
    expect(names.includes('editorial')).toBe(editorial)
    expect(names.includes('tone-auditor')).toBe(editorial)
    expect(names.includes('fact-checker')).toBe(editorial)
    expect(names.includes('draft-score')).toBe(editorial)
    expect(
      rulesFor(repo, {}, 'pr', description, paths).some(({ name }) => name === 'draft-score'),
    ).toBe(editorial)
    expect(
      rules.some(({ file }) => file.includes('node_modules') || file.startsWith('vendor/')),
    ).toBe(false)
  },
)
