// Each convention that comes with wl has a small project here (#641), so what it finds is seen and not
// supposed. The projects have files only: finding a check must not need any of these tools.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { conventionCatalog, conventionsIn } from '../../src/check/conventions.js'
import { detectChecks } from '../../src/check/detect.js'
import { formatResults, outputLines, testLines } from '../../src/check/test-format.js'
import { tempDir } from '../helpers/temp.js'
import { machine, project } from '../setup/fixture.js'

type Files = Record<string, string>
function files(content: Files) {
  const root = tempDir()
  for (const [file, text] of Object.entries(content)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
  }
  return root
}
const scripts = (value: Files, more: object = {}) => JSON.stringify({ scripts: value, ...more })

interface Expected {
  /** Each check as "name: command (file)". */
  checks: string[]
  prepare?: string
  format?: string
}
const SHIPPED: Record<string, [Files, Expected][]> = {
  make: [
    [
      { Makefile: 'VERSION := 1\nall: test\ntest: build\n\t./t\nlint:\n\t./l\n.PHONY: test\n' },
      { checks: ['lint: make lint (Makefile)', 'test: make test (Makefile)'] },
    ],
    [{ GNUmakefile: 'check: test\ntest:\n' }, { checks: ['check: make check (GNUmakefile)'] }],
  ],
  just: [
    [
      { justfile: 'x := "1"\n@test filter="":\n  ./t {{filter}}\nlint:\n  ./l\n' },
      { checks: ['lint: just lint (justfile)', 'test: just test (justfile)'] },
    ],
  ],
  task: [
    [
      {
        'Taskfile.yml': "version: '3'\ntasks:\n  ci:\n    cmds: [./t]\n  test:\n    cmds: [./t]\n",
      },
      { checks: ['ci: task ci (Taskfile.yml)'] },
    ],
  ],
  javascript: [
    [
      {
        'package.json': scripts({ types: 't', lint: 'l', test: 'x', format: 'f' }),
        'yarn.lock': '',
      },
      {
        checks: [
          'typecheck: yarn run types (package.json)',
          'lint: yarn run lint (package.json)',
          'test: yarn run test (package.json)',
        ],
        prepare: 'yarn install --immutable',
        format: 'yarn run format',
      },
    ],
    [
      { 'package.json': scripts({ verify: 'v', test: 'x' }), 'package-lock.json': '{}' },
      { checks: ['verify: npm run verify (package.json)'], prepare: 'npm ci' },
    ],
    [
      { 'package.json': scripts({ test: 'echo "Error: no test specified" && exit 1' }) },
      { checks: [] },
    ],
    [
      {
        'package.json': '{"workspaces":["packages/*","app"]}',
        'packages/b/package.json': scripts({ test: 'x' }),
        'packages/a/package.json': scripts({ check: 'x' }),
        'app/package.json': scripts({ lint: 'x' }),
        'example/package.json': scripts({ test: 'x' }),
      },
      {
        checks: [
          'check-packages-a: cd packages/a && npm run check (packages/a/package.json)',
          'test-packages-b: cd packages/b && npm run test (packages/b/package.json)',
          'lint-app: cd app && npm run lint (app/package.json)',
        ],
      },
    ],
    [
      {
        'package.json': '{}',
        'pnpm-workspace.yaml': 'packages:\n  - \'libs/**\'\n  - "!libs/old"\n',
        'libs/one/package.json': scripts({ test: 'x' }),
      },
      { checks: ['test-libs-one: cd libs/one && npm run test (libs/one/package.json)'] },
    ],
  ],
  python: [
    [
      {
        'pyproject.toml': '[tool.ruff]\n[tool.mypy]\n[dependency-groups]\ndev = ["pytest"]\n',
        'uv.lock': '',
      },
      {
        checks: [
          'types: uv run mypy . (pyproject.toml)',
          'lint: uv run ruff check . (pyproject.toml)',
          'test: uv run pytest -v (pyproject.toml)',
        ],
        prepare: 'uv sync --frozen',
      },
    ],
    [
      { 'requirements-dev.txt': 'pytest==8\n' },
      { checks: ['test: pytest -v (requirements-dev.txt)'] },
    ],
    [{ 'pyproject.toml': '[project]\nname = "x"\n' }, { checks: [] }],
  ],
  go: [
    [
      { 'go.mod': 'module x\n' },
      { checks: ['vet: go vet ./... (go.mod)', 'test: go test -v ./... (go.mod)'] },
    ],
    [
      {
        'go.work': 'go 1.24\n\nuse (\n\t./api\n)\nuse ./cli\n',
        'api/go.mod': '',
        'cli/go.mod': '',
      },
      {
        checks: [
          'vet-api: cd api && go vet ./... (api/go.mod)',
          'test-api: cd api && go test -v ./... (api/go.mod)',
          'vet-cli: cd cli && go vet ./... (cli/go.mod)',
          'test-cli: cd cli && go test -v ./... (cli/go.mod)',
        ],
      },
    ],
  ],
  rust: [
    [{ 'Cargo.toml': '[workspace]\n' }, { checks: ['test: cargo test --workspace (Cargo.toml)'] }],
  ],
  gradle: [
    [
      { 'build.gradle.kts': '', gradlew: '' },
      { checks: ['check: ./gradlew check (build.gradle.kts)'] },
    ],
  ],
  maven: [[{ 'pom.xml': '' }, { checks: ['verify: mvn --batch-mode verify (pom.xml)'] }]],
  dotnet: [
    [
      { 'Titles.sln': '' },
      { checks: ['test: dotnet test --logger "console;verbosity=normal" (Titles.sln)'] },
    ],
  ],
  ruby: [
    [
      { Gemfile: "gem 'rspec'\n", 'Gemfile.lock': '', '.rubocop.yml': '' },
      {
        checks: ['lint: bundle exec rubocop (.rubocop.yml)', 'test: bundle exec rspec (Gemfile)'],
        prepare: 'bundle install',
      },
    ],
  ],
  php: [
    [
      { 'composer.json': '{}', 'phpunit.xml.dist': '', 'composer.lock': '' },
      {
        checks: ['test: vendor/bin/phpunit --testdox (phpunit.xml.dist)'],
        prepare: 'composer install --no-interaction',
      },
    ],
    [
      { 'composer.json': scripts({ test: 'phpunit' }) },
      { checks: ['test: composer run test (composer.json)'] },
    ],
  ],
  elixir: [
    [
      { 'mix.exs': '', 'mix.lock': '' },
      { checks: ['test: mix test --trace (mix.exs)'], prepare: 'mix deps.get' },
    ],
  ],
  swift: [[{ 'Package.swift': '' }, { checks: ['test: swift test (Package.swift)'] }]],
  cmake: [
    [
      { 'CMakeLists.txt': 'enable_testing()\n', '.gitignore': '/build/\n' },
      {
        checks: [
          'test: cmake -S . -B build && cmake --build build && ctest --test-dir build --output-on-failure (CMakeLists.txt)',
        ],
      },
    ],
    // Its build would end in the change of a project that does not ignore it.
    [{ 'CMakeLists.txt': 'enable_testing()\n' }, { checks: [] }],
  ],
}
const seen = (content: Files) => {
  const { checks, prepare, format } = conventionsIn(files(content))
  return {
    checks: checks.map(({ name, command, file }) => `${name}: ${command} (${file})`),
    ...(prepare.length ? { prepare: prepare.map(({ command }) => command).join(' && ') } : {}),
    ...(format ? { format: format.command } : {}),
  }
}

describe('the conventions that come with wl', () => {
  it('have a project here, all of them', () => {
    const { sources } = conventionCatalog(null)
    const names = sources.filter(({ source }) => source === 'bundled').map(({ name }) => name)
    expect(names).toEqual(Object.keys(SHIPPED).sort())
    expect(sources.every(({ valid }) => valid)).toBe(true)
  })
  it.each(
    Object.entries(SHIPPED).flatMap(([name, cases]) =>
      cases.map(
        ([content, expected], index) => [`${name} ${index + 1}`, content, expected] as const,
      ),
    ),
  )('%s', (_, content, expected) => {
    expect(seen(content)).toEqual(expected)
  })
})

// What each tool printed for four tests: one that passes, one that fails, one that breaks and one left out.
describe('the lines of a test', () => {
  it.each([
    [
      'elixir',
      '  * test keeps [L#8]\r  * test keeps (0.00ms) [L#8]\n  * test rounds (up) [L#4]\r  * test rounds (up) (1.1ms) [L#4]\n\n  1) test rounds (up) (TitlesTest)\n  * test waits [L#6]\r  * test waits (skipped) [L#6]\n',
      { keeps: 'passed', 'rounds (up)': 'failed', waits: 'skipped' },
    ],
    [
      'ruby',
      'TitlesTest#test_keeps = 0.00 s = .\nTitlesTest#test_breaks = 0.00 s = E\nTitlesTest#test_waits = 0.00 s = S\nTitlesTest#test_rounds = 0.00 s = F\n',
      { test_keeps: 'passed', test_breaks: 'failed', test_waits: 'skipped', test_rounds: 'failed' },
    ],
  ])('are read for %s', (name, output, expected) => {
    const lines = conventionCatalog(null).loaded.get(name)?.lines ?? ''
    const format = testLines(lines)
    if ('problem' in format) throw new Error(format.problem)
    expect(Object.fromEntries(formatResults(outputLines(output), format))).toEqual(expected)
  })
  it('are right in every convention that has them', () => {
    for (const { lines } of conventionCatalog(null).loaded.values())
      if (lines) expect(testLines(lines)).not.toHaveProperty('problem')
  })
})

describe('several in one project', () => {
  it('uses only the command for everything of a task runner', () => {
    const content = {
      Makefile: 'ci:\n\ttouch ran\n',
      'package.json': scripts({ check: 'touch ran' }),
      'package-lock.json': '{}',
      'go.mod': '',
    }
    const root = files(content)
    expect(conventionsIn(root).checks.map(({ command }) => command)).toEqual(['make ci'])
    // The task runner says nothing about a new copy, and the language does.
    expect(conventionsIn(root).prepare).toEqual([{ command: 'npm ci', file: 'package-lock.json' }])
    expect(existsSync(join(root, 'ran'))).toBe(false)
  })
  it('adds what a task runner does not name, and tells two languages apart', () => {
    expect(seen({ Makefile: 'test:\n\t./t\n', 'go.mod': '' }).checks).toEqual([
      'test: make test (Makefile)',
      'vet: go vet ./... (go.mod)',
    ])
    expect(
      seen({
        'mix.exs': '',
        'mix.lock': '',
        'Cargo.toml': '',
        'composer.json': '{}',
        'composer.lock': '',
      }),
    ).toEqual({
      checks: [
        'test: mix test --trace (mix.exs)',
        'test-rust: cargo test --workspace (Cargo.toml)',
      ],
      prepare: 'mix deps.get && composer install --no-interaction',
    })
  })
  it('leaves the checks of nobody out when a file cannot be read', () => {
    const broken = { 'package.json': '{ "scripts": ', 'Cargo.toml': '' }
    expect(() => detectChecks(files(broken))).toThrow('package.json: ')
    // What somebody declared does not need that file.
    const config = JSON.stringify({ checks: [{ name: 'prove', command: './prove' }] })
    const declared = files({ ...broken, '.wholeloop/config.json': config })
    expect(detectChecks(declared).checks).toEqual([{ name: 'prove', command: './prove' }])
    expect(conventionsIn(declared).lines).toHaveLength(1)
  })
  it('knows nothing in a project of its own', () => {
    expect(seen({ 'main.zz': '', 'prove.sh': '' })).toEqual({ checks: [] })
  })
})

describe('a convention that somebody adds', () => {
  const [, example = ''] =
    /<!-- example: convention -->\n\n```json\n([\s\S]*?)```/.exec(
      readFileSync('docs/extending/convention.md', 'utf8'),
    ) ?? []
  const ZED = {
    'zed.project': 'lint = true\n',
    'zed.pins': '',
    zedw: '#!/bin/sh\n',
    'proofs/a.zed': 'trims titles\n',
  }
  const add = (folder: string, name: string, text: string) => {
    mkdirSync(join(folder, 'conventions', name), { recursive: true })
    writeFileSync(join(folder, 'conventions', name, 'convention.json'), text)
  }

  it('makes the example of the guide ready, for a person or for a repository', async () => {
    const f = machine()
    const [mine, shared] = [project(ZED), project(ZED)]
    const before = await f.look(mine)
    expect(before.project.map(({ name }: { name: string }) => name)).toContain('check')
    add(f.store, 'zed', example)
    const { ready, project: asked } = await f.look(mine)
    expect(asked).toBeUndefined()
    expect(ready).toContainEqual({ name: 'Checks', detail: 'lint, test, from zed.project (Zed)' })
    expect(ready).toContainEqual({ name: 'Worktrees', detail: 'zed fetch --pinned, from zed.pins' })
    expect(await f.wl(mine, 'check', '--list')).toBe(
      'lint: ./zedw lint\ntest: ./zedw prove --all\nFrom zed.project (Zed).',
    )
    expect(JSON.parse(await f.wl(mine, 'check', '--list', '--json'))).toMatchObject({
      source: 'none',
      conventions: [
        { check: 'lint', file: 'zed.project', convention: 'Zed' },
        { check: 'test', file: 'zed.project', convention: 'Zed' },
      ],
    })

    add(join(shared, '.wholeloop'), 'zed', example.replaceAll('{launcher}', 'zed-next'))
    expect(await f.wl(shared, 'check', '--list')).toContain('test: zed-next prove --all')
    await f.wl(shared, 'config', 'add-check', 'prove', './prove')
    expect(await f.wl(shared, 'check', '--list')).toBe('prove: ./prove')
  })

  it('replaces one of wl, and one that cannot be read replaces nothing', () => {
    const f = machine()
    const root = files({ 'Cargo.toml': '' })
    const commands = () => f.here(() => conventionsIn(root).checks.map(({ command }) => command))
    const own = (command: string) =>
      JSON.stringify({
        title: 'Rust',
        detect: { files: ['Cargo.toml'] },
        checks: [{ name: 'test', command }],
      })
    add(f.store, 'rust', own('cargo nextest run'))
    expect(commands()).toEqual(['cargo nextest run'])
    add(join(root, '.wholeloop'), 'rust', own('./prove'))
    expect(commands()).toEqual(['./prove'])
    for (const broken of ['{', '{}', own('x').replace('"Cargo.toml"', '"../other"')]) {
      add(join(root, '.wholeloop'), 'rust', broken)
      expect(commands()).toEqual(['cargo nextest run'])
    }
    expect(f.here(() => conventionCatalog(root).sources).at(-1)).toMatchObject({
      ...{ name: 'rust', source: 'repository', valid: false },
    })
  })
})
