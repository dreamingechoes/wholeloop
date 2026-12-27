// Rehearsal must reach the preview with the approved command and leave production for learn.
import { once } from 'node:events'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { delimiter, join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { run } from '../../src/cli/run.js'
import { runSteps } from '../../src/cost/steps.js'
import { previewCommand, rehearsalGaps } from '../../src/learn/success.js'
import type { RunEvent } from '../../src/state/events.js'
import { projectRun } from '../../src/state/project.js'
import { findRun } from '../../src/state/runs.js'
import { appendEvent, readRun, writeRunFile } from '../../src/state/store.js'
import { specPath } from '../../src/workspace/paths.js'
import { committedBuild, fakeGh, SLUG, SPEC } from '../helpers/flow.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'

const HEAD = 'aabbccddee'

/** A refused rehearsal is recorded (#257); everything else must stay as it was. */
const withoutRefusals = (events: { type: string }[]) =>
  events.filter((event) => event.type !== 'rehearse.refused')
const PR = { url: 'https://github.com/example/fixture/pull/7', number: 7 }
const OPEN = JSON.stringify({ ...PR, state: 'OPEN', headRefOid: HEAD })

async function server(body: string) {
  const requests: string[] = []
  const http = createServer((request, response) => {
    requests.push(request.url ?? '')
    response.end(body)
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  const address = http.address()
  if (!address || typeof address === 'string') throw new Error('Expected a loopback port.')
  return { origin: `http://127.0.0.1:${address.port}`, requests, stop: () => http.close() }
}

const deployed = (origin: string) => ({
  deployments: [{ id: 1 }, { id: 3, production_environment: true }, { id: 2 }],
  statuses: {
    1: [{ id: 10, state: 'success', environment_url: 'https://older.example.invalid' }],
    2: [
      { id: 20, state: 'pending' },
      { id: 21, state: 'success', environment_url: `${origin}/output` },
    ],
    3: [{ id: 30, state: 'success', environment_url: 'https://production.example.invalid' }],
  },
})

it('rehearses the current PR head, reapproves just Success, and checks production after release', async () => {
  const production = await server('<a href="/page/2">Previous page</a>')
  const preview = await server('<a href="/page/2">Previous<!-- -->page</a>')
  try {
    const command = `curl -fsS '${production.origin}/rows?page=3' | grep -q 'Previous page' || { printf '%s\\n' 'Reached the preview' 'Expected page link is missing'; exit 1; }`
    const spec =
      SPEC +
      '\n## Success\n- [ ] The rows link back — checked by command "' +
      command +
      '"\n' +
      '- [ ] Local comparison — checked by command "false"\n' +
      '- [ ] A different host — checked by command "printf ' +
      production.origin +
      '.invalid"\n'
    const { repo, store, gh, io } = await committedBuild({ spec })
    const previewFile = join(tempDir(), 'preview.json')
    writeFileSync(previewFile, JSON.stringify(deployed(preview.origin)))
    const out = () => io({ FAKE_GH_VIEW: OPEN, FAKE_GH_PREVIEW: previewFile })
    expect(await run(['pr', SLUG], out())).toBe(0)
    expect(await run(['config', 'set', 'site', production.origin], out())).toBe(0)
    const before = findRun(store, repo, SLUG)
    expect(before?.phase).toBe('in review')

    const first = out()
    expect(await run(['learn', SLUG, '--rehearse'], first)).toBe(1)
    expect(first.stdout.join('\n')).toContain(
      `Spec: The rows link back — checked by command "${command}"`,
    )
    expect(first.stdout.join('\n')).toContain('not rehearsable: command')
    expect(first.stdout.join('\n')).toContain(
      '\n    Reached the preview\n    Expected page link is missing',
    )
    // The root is probed for a sign-in before any check runs (#245).
    expect(preview.requests).toEqual(['/', '/rows?page=3'])
    expect(production.requests).toEqual([])
    const firstEvent = readRun(store, before?.id ?? '').at(-1)
    expect(firstEvent).toMatchObject({
      type: 'success.rehearsed',
      head: HEAD,
      preview: preview.origin,
      success: [{ status: 'failed' }, { status: 'not run' }, { status: 'not run' }],
    })
    expect(runSteps(readRun(store, before?.id ?? '')).map((step) => step.kind)).not.toContain(
      'learn',
    )

    writeFileSync(specPath(repo, SLUG), spec.replace('Previous page', 'href=./page/2.'))
    const approve = out()
    expect(await run(['plan', 'approve', SLUG], approve)).toBe(0)
    expect(approve.stdout.join('')).toContain(`Next: wl learn ${SLUG} --rehearse`)
    expect(findRun(store, repo, SLUG)).toMatchObject({
      phase: 'in review',
      lastCheck: before?.lastCheck,
      commit: before?.commit,
    })

    const retry = out()
    expect(await run(['learn', SLUG, '--rehearse', '--json'], retry)).toBe(0)
    expect(JSON.parse(retry.stdout.join(''))).toMatchObject({
      schema: 'wholeloop/learn@1',
      rehearsed: true,
      preview: { head: HEAD, origin: preview.origin },
      success: [{ status: 'passed' }, { status: 'not run' }, { status: 'not run' }],
    })
    expect(readFileSync(gh.log, 'utf8')).toContain(`deployments?sha=${HEAD}`)
    expect(production.requests).toEqual([])

    appendEvent(store, before?.id ?? '', repo, {
      type: 'pr.merged',
      ...PR,
      commit: 'cafebabe',
      mergedAt: '2026-12-01T10:00:00Z',
    })
    const learn = out()
    expect(await run(['learn', SLUG, '--decision', 'keep', '--json'], learn)).toBe(0)
    expect(production.requests).toEqual(['/rows?page=3'])
    expect(preview.requests).toEqual(['/', '/rows?page=3', '/', '/rows?page=3'])
    const learned = JSON.parse(learn.stdout.join(''))
    expect(learned.success[0]).toMatchObject({ status: 'passed' })
    expect(learned.decision).toBe('keep')
    expect(learned.rehearsed).toBeUndefined()
    expect(readRun(store, before?.id ?? '').at(-1)?.type).toBe('learn.recorded')
  } finally {
    production.stop()
    preview.stop()
  }
})

function fixture(spec = SPEC, extra: NodeJS.ProcessEnv = {}) {
  const repo = tempRepo()
  const store = tempDir()
  const gh = fakeGh()
  const file = join(tempDir(), 'preview.json')
  const checks = join(tempDir(), 'checks.json')
  const env = {
    PATH: gh.bin + delimiter + process.env.PATH,
    WHOLELOOP_HOME: store,
    FAKE_GH_VIEW: OPEN,
    FAKE_GH_PREVIEW: file,
    FAKE_GH_DEPLOYMENT: checks,
    WHOLELOOP_LAST_READ_MS: '0',
    ...extra,
  }
  appendEvent(store, SLUG, repo, { type: 'plan.started', slug: SLUG })
  appendEvent(store, SLUG, repo, { type: 'pr.opened', ...PR })
  writeRunFile(store, SLUG, 'spec.md', spec)
  writeFileSync(file, '{}')
  writeFileSync(checks, '{}')
  return {
    repo,
    store,
    /** The bodies of the comments posted on the pull request, in order (#276). */
    comments: () =>
      (existsSync(gh.log) ? readFileSync(gh.log, 'utf8').split('\n') : [])
        .filter(Boolean)
        .map((line) => JSON.parse(line) as string[])
        .filter((args) => args[0] === 'pr' && args[1] === 'comment')
        .map((args) => args[args.indexOf('--body') + 1]),
    io: (more: NodeJS.ProcessEnv = {}) => memoryIo(repo, { ...env, ...more }),
    write: (data: object) => writeFileSync(file, JSON.stringify(data)),
    checks: (data: object) => writeFileSync(checks, JSON.stringify(data)),
    events: () => readRun(store, SLUG),
  }
}

it('refuses missing site and a missing or production-only preview without recording a check', async () => {
  const f = fixture()
  const before = f.events()
  const missing = f.io()
  expect(await run(['learn', SLUG, '--rehearse'], missing)).toBe(3)
  expect(missing.stderr.join('\n')).toMatch(
    /^Success not rehearsed: no production site origin is set\.\nNo production site origin is set\.\nNext: tell the person, in your reply, by ending it with this line as written: "Success checks were not rehearsed: no production site origin is set\. Check them on the preview before merging: https:\/\/github\.com\/example\/fixture\/pull\/7\." To rehearse them instead, set it with wl config set site <url>/,
  )
  expect(f.events().at(-1)).toMatchObject({ type: 'rehearse.refused', reason: 'no origin' })
  const json = f.io()
  expect(await run(['learn', SLUG, '--rehearse', '--json'], json)).toBe(3)
  expect(JSON.parse(json.stdout.join(''))).toMatchObject({
    schema: 'wholeloop/error@1',
    message: expect.stringMatching(/^Success not rehearsed: no production site origin is set\./),
    next: expect.stringMatching(/^tell the person, in your reply,/),
  })
  expect(await run(['config', 'set', 'site', 'https://production.example.invalid'], f.io())).toBe(0)
  for (const data of [
    {},
    {
      deployments: [{ id: 1 }],
      statuses: {
        1: [{ id: 10, state: 'success', environment_url: 'https://production.example.invalid' }],
      },
    },
  ]) {
    f.write(data)
    const out = f.io()
    expect(await run(['learn', SLUG, '--rehearse'], out)).toBe(3)
    expect(out.stderr.join('\n')).toContain(
      'No successful preview deployment with an environment URL',
    )
    expect(out.stderr.join('\n')).toMatch(
      /^Success not rehearsed: no preview deployment was found\.\n[\s\S]*Next: tell the person, in your reply,/,
    )
    expect(withoutRefusals(f.events())).toEqual(before)
    expect(f.events().at(-1)).toMatchObject({ type: 'rehearse.refused', reason: 'no preview' })
  }
})

it.each(['ready', 'timeout'])('waits for a pending preview until it is %s', async (outcome) => {
  const f = fixture()
  const out = f.io()
  expect(await run(['config', 'set', 'site', 'https://production.example.invalid'], f.io())).toBe(0)
  f.write({ deployments: [{ id: 2 }], statuses: { 2: [{ id: 20, state: 'in_progress' }] } })
  const before = f.events()
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  try {
    const waiting = run(['learn', SLUG, '--rehearse'], out)
    expect(out.stdout.join('')).toContain('Waiting up to 10 minutes.')
    expect(withoutRefusals(f.events())).toEqual(before)
    if (outcome === 'ready') f.write(deployed('https://preview.example.invalid'))
    else vi.setSystemTime(Date.now() + 585_000)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(await waiting).toBe(outcome === 'ready' ? 0 : 3)
    if (outcome === 'ready') expect(f.events().at(-1)?.type).toBe('success.rehearsed')
    else expect(withoutRefusals(f.events())).toEqual(before)
  } finally {
    vi.useRealTimers()
  }
})

const PENDING_CHECK = { check_runs: [{ status: 'in_progress', conclusion: null, name: 'Preview' }] }
const DONE_CHECK = { check_runs: [{ status: 'completed', conclusion: 'success', name: 'Preview' }] }

it('waits while pull request checks run and no deployment exists yet, then rehearses', async () => {
  const preview = await server('ok')
  const f = fixture()
  try {
    expect(await run(['config', 'set', 'site', 'https://production.example.invalid'], f.io())).toBe(
      0,
    )
    f.checks(PENDING_CHECK)
    const before = f.events()
    const out = f.io()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const waiting = run(['learn', SLUG, '--rehearse'], out)
    expect(out.stdout.join('')).toContain(
      `No preview deployment of ${HEAD.slice(0, 7)} yet, while checks still run (Preview). Waiting up to 10 minutes.`,
    )
    expect(withoutRefusals(f.events())).toEqual(before)
    f.checks(DONE_CHECK)
    f.write(deployed(preview.origin))
    await vi.advanceTimersByTimeAsync(15_000)
    vi.useRealTimers()
    expect(await waiting).toBe(0)
    expect(f.events().at(-1)).toMatchObject({ type: 'success.rehearsed', preview: preview.origin })
  } finally {
    vi.useRealTimers()
    preview.stop()
  }
})

it('reports no preview at once when every pull request check has finished', async () => {
  const f = fixture()
  expect(await run(['config', 'set', 'site', 'https://production.example.invalid'], f.io())).toBe(0)
  f.checks(DONE_CHECK)
  const out = f.io()
  expect(await run(['learn', SLUG, '--rehearse'], out)).toBe(3)
  expect(out.stderr.join('\n')).toContain('No successful preview deployment')
})

it('finds a preview recorded just after every check finished (#285)', async () => {
  const preview = await server('<a href="/topics">Topics</a>')
  const f = fixture(SPEC, { WHOLELOOP_LAST_READ_MS: '800' })
  try {
    expect(await run(['config', 'set', 'site', 'https://production.example.invalid'], f.io())).toBe(
      0,
    )
    f.checks(DONE_CHECK)
    // The provider records the deployment while wl is already deciding there is none.
    const recorded = setTimeout(() => f.write(deployed(preview.origin)), 100)
    const out = f.io()
    expect(await run(['learn', SLUG, '--rehearse'], out), out.stderr.join('\n')).toBe(0)
    clearTimeout(recorded)
    expect(f.events().at(-1)).toMatchObject({ type: 'success.rehearsed', preview: preview.origin })
  } finally {
    preview.stop()
  }
})

const SECRET = 'bypass-0f3a9c'
const HEADER = 'x-preview-bypass'

/** A preview behind a sign-in: 401, 403 or a redirect to another host unless the header is right. */
async function protectedServer(refusal: 401 | 403 | 302) {
  const seen: { url: string; header?: string }[] = []
  const http = createServer((request, response) => {
    const header = request.headers[HEADER]
    seen.push({ url: request.url ?? '', header: typeof header === 'string' ? header : undefined })
    if (header === SECRET) {
      if (request.url === '/moved') {
        response.writeHead(301, { location: '/archive' })
        response.end()
      } else response.end(`<a href="/topics">Topics</a> at ${request.url}`)
    } else if (refusal === 302) {
      response.writeHead(302, { location: 'https://sign-in.example.invalid/login' })
      response.end()
    } else {
      response.writeHead(refusal)
      response.end('Sign in to see this preview')
    }
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  const address = http.address()
  if (!address || typeof address === 'string') throw new Error('Expected a loopback port.')
  return { origin: `http://127.0.0.1:${address.port}`, seen, stop: () => http.close() }
}

const SITE = 'https://production.example.invalid'
const successSpec = (command: string) =>
  `${SPEC}\n## Success\n- [ ] Topics are linked — checked by command \`${command}\`\n`

it.each([401, 403, 302] as const)(
  'refuses a preview answering %s as protected, recording nothing',
  async (status) => {
    const preview = await protectedServer(status)
    const f = fixture(successSpec(`curl -fsS ${SITE}/archive`))
    try {
      expect(await run(['config', 'set', 'site', SITE], f.io())).toBe(0)
      f.write(deployed(preview.origin))
      const before = f.events()
      const out = f.io()
      expect(await run(['learn', SLUG, '--rehearse'], out)).toBe(3)
      expect(out.stderr.join('\n')).toContain(
        `Success not rehearsed: the preview requires authentication.\nThe preview at ${preview.origin} requires authentication. Success checks did not run.`,
      )
      expect(out.stderr.join('\n')).toContain(
        `Next: tell the person, in your reply, by ending it with this line as written: "Success checks were not rehearsed: the preview requires authentication. Check them on the preview before merging: ${PR.url}."`,
      )
      expect(out.stderr.join('\n')).toContain(
        'wl config set preview-header "<Header-Name>:<ENV_VAR>"',
      )
      expect(preview.seen.map(({ url }) => url)).toEqual(['/'])
      expect(withoutRefusals(f.events())).toEqual(before)
      expect(f.events().at(-1)).toMatchObject({ type: 'rehearse.refused', reason: 'protected' })
      const status = f.io()
      expect(await run(['status'], status)).toBe(0)
      expect(status.stdout.join('\n')).toContain(
        'Success not rehearsed: the preview requires authentication',
      )
      const next = f.io()
      expect(await run(['next'], next)).toBe(0)
      expect(next.stdout.join('\n')).toContain(
        'its Success checks were not rehearsed, because the preview requires authentication, so tell the person to check them on the preview',
      )
    } finally {
      preview.stop()
    }
  },
)

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
}

it('reads a protected preview through a loopback proxy that adds the header, keeping the secret out', async () => {
  const preview = await protectedServer(302)
  const command = `curl -fsSL ${SITE}/moved | grep -q 'href="/topics"'`
  const f = fixture(successSpec(command), { PREVIEW_SECRET: SECRET })
  try {
    expect(await run(['config', 'set', 'site', SITE], f.io())).toBe(0)
    expect(await run(['config', 'set', 'preview-header', `${HEADER}:PREVIEW_SECRET`], f.io())).toBe(
      0,
    )
    f.write(deployed(preview.origin))
    const out = f.io()
    expect(await run(['learn', SLUG, '--rehearse'], out)).toBe(0)
    expect(out.stdout.join('\n')).toContain(
      `Rehearsed Success checks on ${preview.origin} (${HEAD.slice(0, 7)}), through a loopback proxy adding ${HEADER}.`,
    )
    // The command followed a redirect within the preview, both requests carrying the header.
    expect(preview.seen.filter(({ header }) => header === SECRET).map(({ url }) => url)).toEqual(
      expect.arrayContaining(['/moved', '/archive']),
    )
    const event = f.events().at(-1)
    expect(event).toMatchObject({
      type: 'success.rehearsed',
      preview: preview.origin,
      success: [{ status: 'passed' }],
    })

    const json = f.io()
    expect(await run(['learn', SLUG, '--rehearse', '--json'], json)).toBe(0)
    const doctor = f.io()
    await run(['doctor', '--json'], doctor)
    expect(JSON.parse(doctor.stdout.join('')).findings).toContainEqual({
      name: 'preview header',
      ok: true,
      detail: `${HEADER}, its value read from PREVIEW_SECRET`,
    })
    const written = [...filesUnder(f.store), ...filesUnder(join(f.repo, '.wholeloop'))]
    for (const text of [
      ...[out, json, doctor].flatMap((io) => [...io.stdout, ...io.stderr]),
      ...written.map((file) => readFileSync(file, 'utf8')),
    ])
      expect(text).not.toContain(SECRET)
  } finally {
    preview.stop()
  }
})

it.each([
  [{}, 'PREVIEW_SECRET, named by preview-header, is not set'],
  [{ PREVIEW_SECRET: 'wrong' }, `still requires authentication with the ${HEADER} header`],
])('refuses a protected preview without a usable secret', async (env, message) => {
  const preview = await protectedServer(401)
  const f = fixture(successSpec(`curl -fsS ${SITE}/archive`), env)
  try {
    expect(await run(['config', 'set', 'site', SITE], f.io())).toBe(0)
    expect(await run(['config', 'set', 'preview-header', `${HEADER}:PREVIEW_SECRET`], f.io())).toBe(
      0,
    )
    f.write(deployed(preview.origin))
    const before = f.events()
    const out = f.io()
    expect(await run(['learn', SLUG, '--rehearse'], out)).toBe(3)
    expect(out.stderr.join('\n')).toContain(message)
    expect(withoutRefusals(f.events())).toEqual(before)
    const doctor = f.io()
    await run(['doctor'], doctor)
    if (!('PREVIEW_SECRET' in env))
      expect(doctor.stdout.join('\n')).toContain(
        `${HEADER}: PREVIEW_SECRET is not set; set it where wl runs before rehearsing`,
      )
  } finally {
    preview.stop()
  }
})

it.each([
  ['x-preview-bypass:PREVIEW_SECRET', 0],
  ['none', 0],
  ['x-preview-bypass', 3],
  ['x-preview-bypass:the secret', 3],
  ['bad header:PREVIEW_SECRET', 3],
])('validates preview-header %s', async (value, code) => {
  const f = fixture()
  const out = f.io()
  expect(await run(['config', 'set', 'preview-header', value], out)).toBe(code)
  if (code) expect(out.stderr.join('\n')).toContain('"<Header-Name>:<ENV_VAR>"')
})

it.each([
  ['a rehearsal runs', { type: 'success.rehearsed', head: HEAD, preview: 'p', success: [] }],
  [
    'the pull request merges',
    { type: 'pr.merged', url: PR.url, number: PR.number, commit: 'c0ffee', mergedAt: 'x' },
  ],
] as const)('keeps a refused rehearsal in the state until %s', (_name, event) => {
  const base = {
    schema: 'wholeloop/event@1' as const,
    at: '2026-12-12T10:00:00Z',
    run: 'r',
    repo: '/repo',
  }
  const events: RunEvent[] = [
    { ...base, type: 'plan.started', slug: SLUG },
    { ...base, type: 'rehearse.refused', reason: 'protected' },
  ]
  expect(projectRun(events)?.unrehearsed).toBe('protected')
  expect(projectRun([...events, { ...base, ...event } as RunEvent])?.unrehearsed).toBeUndefined()
})

it.each([
  ['a path', `curl -fsS ${SITE}/archive`, 'curl -fsS https://p.invalid/archive'],
  ['a shell variable', `curl -fsS ${SITE}$path`, 'curl -fsS https://p.invalid$path'],
  ['a braced variable', `curl -fsS "${SITE}\${path}"`, 'curl -fsS "https://p.invalid${path}"'],
  ['the end', `curl -fsS ${SITE}`, 'curl -fsS https://p.invalid'],
  ['a lookalike host', `curl -fsS ${SITE}.evil.invalid/`, null],
  ['a port', `curl -fsS ${SITE}:8080/`, null],
])('replaces the site origin followed by %s', (_name, command, expected) => {
  expect(previewCommand(command, SITE, 'https://p.invalid')).toBe(expected)
})

it('lists the Success lines a rehearsal will not run at approval, and none when all will', async () => {
  const spec = `${SPEC}
## Success
- [ ] Topics are linked — checked by command \`curl -fsS ${SITE}/archive\`
- [ ] Every topic page is counted — checked by command \`node count-topics.mjs\`
- [ ] The archive reads well — checked by the person, at 375px
`
  const f = fixture(spec)
  expect(await run(['config', 'set', 'site', SITE], f.io())).toBe(0)
  const gaps = rehearsalGaps(spec, SITE)
  expect(gaps).toEqual([
    {
      text: 'Every topic page is counted',
      reasons: ['command "node count-topics.mjs" does not use the site origin'],
    },
    { text: 'The archive reads well', reasons: ['checked by the person'] },
  ])
  expect(
    rehearsalGaps(
      `${SPEC}\n## Success\n- [ ] Linked — checked by command \`curl ${SITE}/\`\n`,
      SITE,
    ),
  ).toEqual([])
})

it('names another origin and the site, so a misspelt domain shows at approval (#268)', () => {
  const spec = `${SPEC}
## Success
- [ ] Answers — checked by command \`curl -fsS https://examples.org/archive | grep -q Topics\` and checked by command \`curl -fsS ${SITE}/\`
`
  expect(rehearsalGaps(spec, SITE)).toEqual([
    {
      text: 'Answers',
      reasons: [
        `command "curl -fsS https://examples.org/archive | grep -q Topics" uses https://examples.org, not the site ${SITE}`,
      ],
    },
  ])
})

describe('a refused rehearsal on the pull request (#276)', () => {
  it('is commented once per reason and head, with the Success lines and the way in', async () => {
    const preview = await protectedServer(401)
    const command = `curl -fsS ${SITE}/archive`
    const f = fixture(successSpec(command))
    try {
      expect(await run(['config', 'set', 'site', SITE], f.io())).toBe(0)
      f.write(deployed(preview.origin))
      expect(await run(['learn', SLUG, '--rehearse'], f.io())).toBe(3)
      const [body, ...more] = f.comments()
      expect(more).toEqual([])
      expect(body).toContain(
        '**Success checks not rehearsed: the preview requires authentication.**',
      )
      expect(body).toContain(`- Topics are linked — checked by command \`${command}\``)
      expect(body).toContain(
        'To let wl rehearse them, give rehearsals access with wl config set preview-header',
      )
      expect(f.events().at(-1)).toMatchObject({
        type: 'rehearse.refused',
        reason: 'protected',
        head: HEAD,
        commented: true,
      })
      expect(await run(['learn', SLUG, '--rehearse'], f.io())).toBe(3)
      expect(f.comments()).toHaveLength(1)
    } finally {
      preview.stop()
    }
  })

  it('still refuses, and says so, when the comment cannot be posted', async () => {
    const preview = await protectedServer(401)
    const f = fixture(successSpec(`curl -fsS ${SITE}/archive`))
    try {
      expect(await run(['config', 'set', 'site', SITE], f.io())).toBe(0)
      f.write(deployed(preview.origin))
      const out = f.io({ FAKE_GH_COMMENT: 'fail' })
      expect(await run(['learn', SLUG, '--rehearse'], out)).toBe(3)
      expect(out.stderr.join('\n')).toContain(
        'The comment on the pull request could not be posted, so only your reply tells the person.',
      )
      expect(f.events().at(-1)).not.toHaveProperty('commented')
    } finally {
      preview.stop()
    }
  })

  it('is followed by the result when a later rehearsal runs', async () => {
    const preview = await protectedServer(302)
    const f = fixture(successSpec(`curl -fsSL ${SITE}/moved | grep -q 'href="/topics"'`), {
      PREVIEW_SECRET: SECRET,
    })
    try {
      expect(await run(['config', 'set', 'site', SITE], f.io())).toBe(0)
      f.write(deployed(preview.origin))
      expect(await run(['learn', SLUG, '--rehearse'], f.io())).toBe(3)
      expect(
        await run(['config', 'set', 'preview-header', `${HEADER}:PREVIEW_SECRET`], f.io()),
      ).toBe(0)
      const json = f.io()
      expect(await run(['learn', SLUG, '--rehearse', '--json'], json)).toBe(0)
      expect(JSON.parse(json.stdout.join(''))).toMatchObject({ commented: true })
      const [, result] = f.comments()
      expect(result).toContain(
        `**Rehearsed Success checks on ${preview.origin} (${HEAD.slice(0, 7)}).**`,
      )
      expect(result).toContain('Topics are linked')
      expect(result).not.toContain(SECRET)
    } finally {
      preview.stop()
    }
  })
})
