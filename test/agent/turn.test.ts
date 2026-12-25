// What passes between a turn in an environment and the wl outside it, for each client (#609).
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import { ADAPTERS } from '../../adapters/index.js'
import { writeExecutable } from '../../measure/smoke/executable.js'
import { openHome, sessionContext } from '../../src/agent/records.js'
import { runInEnvironment } from '../../src/agent/turn.js'
import type { ClientAdapter } from '../../src/install/adapter.js'
import { projectRunner } from '../../src/integrations/project-runner.js'
import { isolatedClientEnv } from '../helpers/io.js'
import { run as git, tempDir, tempRepo } from '../helpers/temp.js'

/** Runs the command that it is given, as a container would, with the variables that it is told. */
const WRAPPER = `[ "$WHOLELOOP_PURPOSE" = end ] && exit 0
set -- PATH="$PATH"
for name in $WHOLELOOP_VARIABLES; do eval "set -- \\"\\$@\\" \\"$name=\\$$name\\""; done
exec env -i "$@" sh -c "$WHOLELOOP_COMMAND"`

function place(client: string, script: string) {
  const root = tempRepo({
    '.wholeloop/config.json': JSON.stringify({
      bindings: {
        'run.agent': { channel: 'command', source: WRAPPER },
        'run.project': { channel: 'command', source: 'sh -c "$WHOLELOOP_COMMAND"' },
      },
    }),
    'titles.js': 'module.exports = 1\n',
  })
  const work = join(tempDir(), 'work')
  git(root, 'git', ['worktree', 'add', '--quiet', '--detach', work])
  const bin = tempDir()
  // It answers as wl would, with what it received.
  writeExecutable(
    join(bin, 'wl'),
    `#!/bin/sh
printf 'args:'; printf ' [%s]' "$@"; echo
echo "in $PWD for $WHOLELOOP_HEADLESS, session $CLAUDE_CODE_SESSION_ID$CODEX_THREAD_ID$OPENCODE_SESSION_ID"
echo "isolated $WHOLELOOP_ISOLATED, hooks $(git config core.hooksPath)"
echo problem >&2
exit 3
`,
  )
  writeExecutable(join(bin, client), `#!/bin/sh\n${script}\n`)
  const store = tempDir()
  const env = {
    ...isolatedClientEnv(),
    ...{ WHOLELOOP_HOME: store, PATH: [bin, process.env.PATH].join(delimiter) },
    ...{ OPENAI_API_KEY: 'o', ANTHROPIC_API_KEY: 'a', OPENCODE_API_KEY: 'c', GH_TOKEN: 'g' },
  }
  return { root, work: realpathSync(work), store, env, adapter: ADAPTERS[client] as ClientAdapter }
}

async function turn(
  f: ReturnType<typeof place>,
  more: { reads?: true; args?: string[]; source?: string } = {},
) {
  const { args = [], source = WRAPPER, ...rest } = more
  const { home } = openHome(f.store, 'own', f.adapter, { root: f.root })
  const result = await runInEnvironment({
    ...{ environment: { location: 'box', source, directory: f.root }, adapter: f.adapter, args },
    ...{ settings: { SETTING: "it's one" }, root: f.root, store: f.store, work: f.work },
    ...{ id: 'own', home: 'own', slug: 'titles', env: f.env, limit: 20_000 },
    ...{ marks: { WHOLELOOP_HEADLESS: 'own' }, ...rest },
  })
  return { ...result, home }
}

it.each([
  ['claude', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_SESSION_ID', '.claude/skills'],
  ['codex', 'OPENAI_API_KEY', 'CODEX_THREAD_ID', '.agents/skills'],
  ['opencode', 'OPENCODE_API_KEY', 'OPENCODE_SESSION_ID', '.config/opencode/skills'],
])('gives %s its sign-in, its skills and a wl that answers from outside', async (...given) => {
  const [client, key, session, skills] = given
  const f = place(
    client,
    `echo "home $HOME"
echo "arguments $1|$2"
echo "setting $SETTING"
env | grep -E '_KEY=|_TOKEN=|WHOLELOOP_HOME' | sort
export ${session}=one-session
wl plan check 'two words' "it's
two lines"
echo "code $?"`,
  )
  const { output, home, error } = await turn(f, { args: ['say hello', "it's"] })
  expect(error).toBeUndefined()
  expect(output.split('\n')).toEqual([
    `home ${home}`,
    "arguments say hello|it's",
    "setting it's one",
    // OpenCode works with the key of any provider, and the others only with their own.
    ...(client === 'opencode' ? ['ANTHROPIC_API_KEY=a', 'OPENAI_API_KEY=o'] : []),
    `${key}=${{ claude: 'a', codex: 'o', opencode: 'c' }[client]}`,
    "args: [plan] [check] [two words] [it's",
    'two lines]',
    `in ${f.work} for own, session one-session`,
    'isolated box, hooks /dev/null',
    'code 3',
    '',
  ])
  expect(existsSync(join(home, skills, 'wl-plan', 'SKILL.md'))).toBe(true)
  expect(existsSync(join(home, '.codex', 'rules', 'default.rules'))).toBe(client === 'codex')
  // What the client recorded there can be found by its session.
  const context = { home: '/nowhere', env: f.env, root: f.root }
  expect(sessionContext(client, 'one-session', context)).toMatchObject({ home, elsewhere: true })
  expect(sessionContext(client, 'another', context)).toBe(context)
})

const REFUSED: [string, string, string][] = [
  ['the record of another run', 'wl status others', 'can only read its own run: wl status titles.'],
  ['the record of every run', 'wl log', 'can only read its own run: wl log titles.'],
  ['what is about this machine', 'wl doctor', 'cannot use wl doctor'],
  ['a call from another folder', 'cd / && wl plan check titles', 'from the checkout of this turn.'],
  [
    'a link to a file of this machine',
    'ln -s /etc/hosts notes.md && wl build finish titles',
    'notes.md is a link that leads out of the checkout.',
  ],
  [
    'a link among the working files',
    'mkdir -p .wholeloop/work/titles && ln -s /etc/hosts .wholeloop/work/titles/spec.md && wl plan check titles',
    '.wholeloop/work/titles/spec.md is a link that leads out of the checkout.',
  ],
  [
    'another place for Git',
    'rm .git && echo "gitdir: /tmp/other" > .git && wl build finish titles',
    'The .git file of this checkout cannot change.',
  ],
]
it.each(REFUSED)('does not answer for %s', async (_, script, reason) => {
  const f = place('codex', `(${script}) 2>&1; echo "code $?"`)
  const before = readFileSync(join(f.work, '.git'), 'utf8')
  const { output, error } = await turn(f)
  expect(output).toContain(reason)
  expect(output).toContain('code 3')
  expect(output).not.toContain('args:')
  expect(readFileSync(join(f.work, '.git'), 'utf8')).toBe(before)
  // wl reads the checkout after the turn too, so a link there ends the step.
  expect(error).toBe(
    script.includes('notes.md') ? 'notes.md is a link that leads out of the checkout.' : undefined,
  )
  expect(existsSync(join(f.work, '.wholeloop/work/titles/spec.md'))).toBe(false)
})

it('answers calls that are made together, and a link inside the checkout is fine', async () => {
  const f = place(
    'codex',
    'ln -s titles.js same.js\n(wl plan check one &\nwl plan check two &\nwl plan check three &\nwait) 2>/dev/null',
  )
  const { output, error } = await turn(f)
  expect(error).toBeUndefined()
  for (const name of ['one', 'two', 'three']) expect(output).toContain(`[${name}]`)
})

it('writes no skill through a link that a turn left in its home', async () => {
  const f = place('codex', 'rm -rf "$HOME/.agents" && ln -s "$OUTSIDE" "$HOME/.agents"')
  const { home } = await turn(f)
  const outside = mkdtempSync(join(tempDir(), 'outside-'))
  mkdirSync(join(outside, 'skills', 'wl-plan'), { recursive: true })
  writeFileSync(join(outside, 'skills', 'wl-plan', 'SKILL.md'), 'mine')
  git(home, 'rm', ['-f', '.agents'])
  symlinkSync(outside, join(home, '.agents'))
  openHome(f.store, 'own', f.adapter, { root: f.root })
  expect(readFileSync(join(outside, 'skills', 'wl-plan', 'SKILL.md'), 'utf8')).toBe('mine')
  expect(readFileSync(join(home, '.agents', 'skills', 'wl-plan', 'SKILL.md'), 'utf8')).toContain(
    'name: wl-plan',
  )
})

it('runs the checks where the main checkout says, whatever the turn wrote', () => {
  const f = place('codex', 'true')
  writeFileSync(join(f.work, '.wholeloop', 'config.json'), '{"bindings":{}}')
  expect(projectRunner(f.work, f.env).source).toBe('sh -c "$WHOLELOOP_COMMAND"')
  // Without an environment for the turns, a branch can still change it, as before.
  writeFileSync(join(f.root, '.wholeloop', 'config.json'), '{"bindings":{}}')
  expect(projectRunner(f.work, f.env).source).toBeNull()
})

it('lets a reader write only its home and its calls', async () => {
  const f = place('codex', 'true')
  const seen = join(tempDir(), 'seen')
  const source = `printf '%s\\n' "$WHOLELOOP_PURPOSE" "$WHOLELOOP_WRITE" = "$WHOLELOOP_READ" >> ${seen}`
  await turn(f, { reads: true, source })
  const [writes = '', reads = ''] =
    readFileSync(seen, 'utf8').split('\nend\n')[0]?.split('\n=\n') ?? []
  expect(writes).not.toContain(f.work)
  expect(reads).toContain(f.work)
})

it.each([
  ['remote.origin.url', 'https://user:fixture-word@example.invalid/a.git', 'remote.origin.url'],
  ['remote.origin.url', `https://${'t'.repeat(24)}@example.invalid/a.git`, 'remote.origin.url'],
  ['http.https://example.invalid/.extraheader', 'AUTHORIZATION: fixture-word', undefined],
  ['url.https://u:fixture-word@example.invalid/.insteadOf', 'short:', 'url.<address>.insteadof'],
  ['credential.helper', '!f() { echo password=fixture-word; }; f', 'credential.helper'],
])('starts nothing while Git keeps a credential in %s', async (key, value, named = key) => {
  const f = place('codex', 'echo started')
  git(f.root, 'git', ['config', key, value])
  const { unavailable, output } = await turn(f)
  expect(output).toBe('')
  expect(unavailable?.message).toBe(
    `The Git configuration of this repository holds a credential in ${named}, and a turn in box would read it.`,
  )
})

it('starts with addresses that hold no credential', async () => {
  const f = place('codex', 'echo started')
  git(f.root, 'git', ['config', 'remote.origin.url', 'ssh://git@example.invalid/a.git'])
  git(f.root, 'git', ['config', 'remote.other.url', 'https://somebody@example.invalid/a.git'])
  git(f.root, 'git', ['config', 'credential.helper', 'store'])
  expect((await turn(f)).output).toBe('started\n')
})
