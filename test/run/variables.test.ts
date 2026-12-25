// A turn without a person receives the variables of its list, and the code of its change fewer (#608).
import { appendFileSync, chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { runProjectCommand } from '../../src/integrations/project-runner.js'
import { turnVariables } from '../../src/run/guard.js'
import { readOnlyTurn } from '../../src/run/reader.js'
import { checkVariables, leftOut, pick, withCheckNames } from '../../src/shared/variables.js'
import { readRepositoryState, writeRepositoryState } from '../../src/state/store.js'
import { storeText } from '../helpers/store-text.js'
import { run as git, tempDir } from '../helpers/temp.js'
import { fixture, idea } from './headless-fixture.js'

const SIGN_IN = {
  claude: 'CLAUDE_CODE_OAUTH_TOKEN',
  codex: 'CODEX_API_KEY',
  opencode: 'OPENCODE_API_KEY',
}
const SECRETS = {
  REGISTRY_TOKEN: 'value-of-the-registry',
  CLOUD_SECRET_KEY: 'value-of-the-cloud',
  SSH_AUTH_SOCK: '/value/of/the/agent',
  EDITOR: 'value-of-the-editor',
}
const NEEDED = { DATABASE_URL: 'value-of-the-database', STORYBOOK_PORT: '6006' }

it.each(Object.entries(SIGN_IN))(
  'gives %s its sign-in and the list, and the checks only the list',
  async (client, signIn) => {
    const adapter = ADAPTERS[client]
    if (!adapter) throw new Error(`No client ${client}.`)
    const bin = tempDir()
    const seen = join(bin, 'seen.json')
    writeExecutable(
      join(bin, client),
      `#!${process.execPath}
const { env } = process
require('node:fs').writeFileSync(env.WHOLELOOP_TEST_NAMES, JSON.stringify(env))
`,
    )
    const work = tempDir()
    const others = Object.values(SIGN_IN).filter((name) => name !== signIn)
    const own: NodeJS.ProcessEnv = {
      ...{ PATH: `${bin}:/usr/bin:/bin`, HOME: work, LANG: 'en_GB.UTF-8', LC_ALL: 'C' },
      ...{ ...SECRETS, ...NEEDED, WHOLELOOP_TEST_NAMES: seen },
      ...Object.fromEntries(Object.values(SIGN_IN).map((name) => [name, `value-of-${name}`])),
    }
    const env = withCheckNames(own, ['DATABASE_URL', 'STORYBOOK_*'])
    await readOnlyTurn({
      ...{ adapter, model: null, work, root: work, store: tempDir(), limit: 20_000 },
      ...{ prompt: 'Print your variables.', env, marks: {} },
    })
    const turn = JSON.parse(readFileSync(seen, 'utf8'))
    expect(turn).toMatchObject({ ...NEEDED, LC_ALL: 'C', [signIn]: `value-of-${signIn}` })
    for (const name of [
      ...Object.keys(SECRETS),
      ...others.filter((name) => !name.startsWith('OPENAI')),
    ])
      expect(turn, name).not.toHaveProperty(name)

    // The wl that this turn calls gives less to the code of the change.
    const checked = await runProjectCommand(
      `"${process.execPath}" -p "JSON.stringify(process.env)"`,
      { cwd: work, env: turn, timeoutMs: 20_000, captureStdout: true },
      { location: 'local', source: null, scope: 'default' },
    )
    const check = JSON.parse(checked.stdout ?? '')
    expect(check).toMatchObject(NEEDED)
    for (const name of [...Object.keys(SECRETS), ...Object.values(SIGN_IN)])
      expect(check, name).not.toHaveProperty(name)
  },
  30_000,
)

it('passes everything to a session and to a grant from before', () => {
  const own = { ...SECRETS, OPENCODE_API_KEY: 'one' }
  const { opencode } = ADAPTERS
  if (!opencode) throw new Error('No client.')
  expect(turnVariables(own, opencode)).toEqual(own)
  expect(checkVariables(own)).toEqual(own)
  // The wl of a turn finds the records of the other clients, and never a whole configuration of theirs.
  const others = { CODEX_HOME: '/records', CLAUDE_CONFIG_DIR: '{"key":"one"}' }
  expect(turnVariables(withCheckNames({ ...own, ...others }, []), opencode)).toEqual({
    ...{ CODEX_HOME: '/records', OPENCODE_API_KEY: 'one', WHOLELOOP_CHECK_VARIABLES: '' },
  })
  // A list that is empty is still a list.
  expect(checkVariables(withCheckNames(own, []))).toEqual({})
})

it.each([
  ['an address without a password', 'http://proxy.example:3128', true],
  ['an address with a password', 'http://user:pass@proxy.example:3128', false],
])('gives a proxy to a turn when it has %s', (_, value, given) => {
  expect('https_proxy' in pick({ https_proxy: value }, [])).toBe(given)
})

it('names what stays out, what looks like a credential apart', () => {
  const env = { ...SECRETS, GITHUB_PAT: 'x', DB_PASSWORD: 'x', PATH: '/bin', PAGER: 'less' }
  expect(leftOut(env, pick(env, []))).toEqual({
    credentials: [
      ...['CLOUD_SECRET_KEY', 'DB_PASSWORD', 'GITHUB_PAT', 'REGISTRY_TOKEN', 'SSH_AUTH_SOCK'],
    ],
    others: ['EDITOR', 'PAGER'],
  })
})

/**
 * A run whose check and commit hook write down the names that they received. Never the values, because
 * the environment of whoever runs the tests is real.
 */
async function printing() {
  const f = await fixture()
  const names = join(tempDir(), 'names.jsonl')
  const line = (who: string) =>
    `require('node:fs').appendFileSync(process.env.WHOLELOOP_TEST_NAMES, JSON.stringify({ who: '${who}', names: Object.keys(process.env) }) + '\\n')\n`
  appendFileSync(join(f.root, 'titles.test.js'), line('check'))
  git(f.root, 'git', ['commit', '--quiet', '-am', 'test: print the variables'])
  git(f.root, 'git', ['push', '--quiet', 'origin', 'main'])
  const hooks = join(f.root, '.git', 'hooks')
  mkdirSync(hooks, { recursive: true })
  writeFileSync(join(hooks, 'pre-commit'), `#!${process.execPath}\n${line('hook')}`)
  chmodSync(join(hooks, 'pre-commit'), 0o755)
  const extra = {
    ...{ ...SECRETS, ...NEEDED, OPENCODE_API_KEY: 'value-of-the-client' },
    WHOLELOOP_TEST_NAMES: names,
  }
  const received = () =>
    readFileSync(names, 'utf8')
      .trim()
      .split('\n')
      .map((text) => JSON.parse(text) as { who: string; names: string[] })
  const built = async () => {
    const { result } = await f.invoke(idea, extra)
    return f.invoke(['run', result.slug, '--reply', 'I approve the spec as written.'], extra)
  }
  return { ...f, extra, received, built }
}
const GRANT = ['policy', 'grant', '--until', 'built']

it('limits a whole run to the list of its grant, and writes no value anywhere', async () => {
  const f = await printing()
  await f.invoke(['config', 'set', 'turn-env', 'DATABASE_URL,ABSENT_NAME', '--user'], f.extra)
  const granted = await f.invoke(GRANT, f.extra)
  expect(granted.result.variables).toMatchObject({
    ...{ all: false, signIn: expect.arrayContaining(['OPENCODE_API_KEY']) },
    ...{ missing: ['ABSENT_NAME'], received: expect.arrayContaining(['DATABASE_URL', 'PATH']) },
    credentials: expect.arrayContaining(['CLOUD_SECRET_KEY', 'REGISTRY_TOKEN', 'SSH_AUTH_SOCK']),
  })
  const shown = await f.text(['policy', 'show'], f.extra)
  expect(shown).toContain('Not set here: ABSENT_NAME, which turn-env names.')
  expect(shown).toMatch(/stay out: .*CLOUD_SECRET_KEY.*REGISTRY_TOKEN.*SSH_AUTH_SOCK/)
  // Only what the person saw at the grant counts, so no change can add a name for itself.
  const wider = 'DATABASE_URL,REGISTRY_TOKEN'
  await f.invoke(['config', 'set', 'turn-env', wider, '--user'], f.extra)
  const ended = await f.built()
  expect(ended.result, JSON.stringify(ended.result)).toMatchObject({ endpoint: 'built' })

  const received = f.received()
  expect(new Set(received.map(({ who }) => who))).toEqual(new Set(['turn', 'check', 'hook']))
  for (const { who, names } of received) {
    expect(names, who).toContain('DATABASE_URL')
    for (const name of [...Object.keys(SECRETS), 'STORYBOOK_PORT'])
      expect(names, who).not.toContain(name)
    expect(names.includes('OPENCODE_API_KEY'), who).toBe(who === 'turn')
  }
  const printed = [granted, ended].map((answer) => JSON.stringify(answer)).join('\n') + shown
  for (const value of Object.values({
    ...SECRETS,
    one: NEEDED.DATABASE_URL,
    two: 'value-of-the-client',
  })) {
    expect(printed).not.toContain(value)
    expect(storeText(f.store)).not.toContain(value)
  }
}, 60_000)

it('works as before under a grant from before the list', async () => {
  const f = await printing()
  await f.invoke(GRANT, f.extra)
  const { variables: _, ...old } = readRepositoryState(f.store, 'policy', f.root) as {
    variables?: string[]
  }
  writeRepositoryState(f.store, 'policy', f.root, old)
  expect(await f.text(['policy', 'show'], f.extra)).toContain(
    'Variables: a turn and its checks receive every one, because this grant is from before the list. The next grant uses it.',
  )
  const ended = await f.built()
  expect(ended.result, JSON.stringify(ended.result)).toMatchObject({ endpoint: 'built' })
  for (const { names } of f.received())
    expect(names).toEqual(expect.arrayContaining(Object.keys(SECRETS)))
}, 60_000)

it('says in doctor which name of the setting is not set here', async () => {
  const f = await fixture()
  await f.invoke(['config', 'set', 'turn-env', 'DATABASE_URL,ABSENT_NAME,STORYBOOK_*', '--user'])
  const { result } = await f.invoke(['doctor'], { DATABASE_URL: 'value-of-the-database' })
  expect(result.findings).toContainEqual({
    ...{ name: 'turn-env', ok: false },
    detail: 'ABSENT_NAME is not set here, so a turn without you would not receive it',
  })
})

it.each([
  [
    'DATABASE_URL=secret',
    'turn-env takes none or names of variables such as DATABASE_URL,STORYBOOK_*, without their values.',
  ],
  ['*', 'turn-env takes none or names of variables such as DATABASE_URL,STORYBOOK_*, not *.'],
])('does not take %s as a name', async (value, message) => {
  const f = await fixture()
  const refused = await f.invoke(['config', 'set', 'turn-env', value, '--user'])
  expect(refused.code).not.toBe(0)
  expect(refused.result.message).toBe(message)
  expect(message).not.toContain('secret')
})
