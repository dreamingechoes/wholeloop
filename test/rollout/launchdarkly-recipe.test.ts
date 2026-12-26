// The exposure of a flag of another service through its recipe (#630). The stand-in keeps the flag, and
// only the command that the person runs changes it.
import { expect, it } from 'vitest'
import { run } from '../../src/cli/run.js'
import { runCommand } from '../../src/shared/process.js'
import { withLocationEnv } from '../../src/state/location.js'
import {
  type Answer,
  type Asked,
  launchDarklyFlag,
  runRecipe,
  SECRET,
  standIn,
  towards,
} from '../check/service-recipes.js'
import { memoryIo } from '../helpers/io.js'
import { tempDir, tempRepo } from '../helpers/temp.js'
import { call, decide, fixture } from '../product-errors/fixture.js'

const APPLY = ['config', 'apply', 'launchdarkly-exposure', '--json']
const values = (flag: string) =>
  ['project=web', 'environment=production', `flag=${flag}`].flatMap((one) => ['--value', one])

/** What the recipe binds for a flag, in a repository of its own. */
async function applied(flag: string) {
  const io = memoryIo(tempRepo({ 'a.js': '' }), { HOME: tempDir(), WHOLELOOP_HOME: tempDir() })
  const code = await withLocationEnv(io.env, () => run([...APPLY, ...values(flag)], io))
  const said = io.stdout.join('')
  return { code, said, added: JSON.parse(said).added }
}

it('names the point after the flag, and refuses a key that cannot name one', async () => {
  const { code, added } = await applied('checkout')
  expect(code).toBe(0)
  expect(added).toMatchObject([{ point: 'flag.checkout', channel: 'command' }])
  expect(added[0].change).toMatch(/-- 'web' 'production' \{flag\} \{percent\} \{from\}$/)
  expect(await applied('Checkout.New')).toMatchObject({
    code: 2,
    said: expect.stringContaining('Use an integration point such as'),
  })
})

it('reads the percentage and leaves each change to the person', async () => {
  const flag = { on: false, weight: 0 }
  const server = await standIn(({ method, headers, body, url }: Asked): Answer => {
    if (headers.authorization !== SECRET || !url.pathname.endsWith('/web/checkout'))
      return { status: 401, json: { message: SECRET } }
    if (method !== 'PATCH') return { json: launchDarklyFlag(flag.weight, flag.on) }
    const { environmentKey, instructions } = body as {
      environmentKey: string
      instructions: { kind: string; rolloutWeights?: Record<string, number> }[]
    }
    if (
      environmentKey !== 'production' ||
      headers['content-type'] !== 'application/json; domain-model=launchdarkly.semanticpatch'
    )
      return { status: 400, json: { message: SECRET } }
    for (const { kind, rolloutWeights } of instructions) {
      if (kind === 'turnFlagOn') flag.on = true
      if (rolloutWeights) {
        expect(rolloutWeights['id-true']).toBe(100_000 - (rolloutWeights['id-false'] ?? 0))
        flag.weight = rolloutWeights['id-true'] ?? 0
      }
    }
    return { json: launchDarklyFlag(flag.weight, flag.on) }
  })
  try {
    const env = { LAUNCHDARKLY_ACCESS_TOKEN: SECRET, ...towards(server.url) }
    const [{ source, change }] = (await applied('checkout')).added
    const f = await fixture({ widened: false })
    await f.done([
      ...['config', 'bind', 'flag.checkout', 'command', source, '--change', change, '--user'],
    ])
    expect((await f.done(call, env)).out).toContain('0%')
    const { out } = await f.done(decide('widen', 'The numbers are good.'), env)
    const [, command = ''] =
      /Prepared change: (node -e '.*' 'production' checkout 25 0)$/ms.exec(out) ?? []
    expect(command).not.toBe('')
    const apply = (text: string) =>
      runCommand(text, {
        cwd: tempDir(),
        env: { PATH: process.env.PATH, ...env },
        timeoutMs: 120_000,
      })
    // Preparing it changed nothing, and wl says so when it reads it back too early.
    expect(server.asked.every(({ method }) => method === 'GET')).toBe(true)
    const early = await f.invoke([...call, '--applied'], env)
    expect(early.code, early.out).not.toBe(0)

    // Somebody moved it between the reading and the command, so it does not raise it.
    Object.assign(flag, { on: true, weight: 5_000 })
    expect(await apply(command)).toMatchObject({
      exitCode: 1,
      output: 'The flag is at 5%, and not at 0%\n',
    })
    expect(server.asked.every(({ method }) => method === 'GET')).toBe(true)
    Object.assign(flag, { on: false, weight: 0 })
    const changed = await apply(command)
    expect(changed).toMatchObject({ exitCode: 0, output: 'checkout is at 25% in production\n' })
    expect(flag).toEqual({ on: true, weight: 25_000 })
    expect((await f.done([...call, '--applied'], env)).out).toContain('25%')

    // Lowering it is right from anywhere.
    flag.weight = 60_000
    expect(await apply(command.replace(/25 0$/, '10 25'))).toMatchObject({ exitCode: 0 })
    expect(flag.weight).toBe(10_000)

    // Somebody changes it there, without wl.
    flag.weight = 60_000
    const drifted = await f.done(call, env)
    expect(drifted.out).toContain('read 60%, last recorded 25%')
    expect(out + drifted.out + changed.output + JSON.stringify(f.events())).not.toContain(SECRET)
  } finally {
    server.close()
  }
})

it.each<[string, object, string]>([
  ['off', launchDarklyFlag(50_000, false), '0%'],
  ['whole', { fallthrough: { variation: 0 } }, '100%'],
  ['closed', { fallthrough: { variation: 1 } }, '0%'],
])('reads a flag that is %s', async (_, given, prints) => {
  const whole = launchDarklyFlag(0)
  const json =
    'environments' in given
      ? given
      : { ...whole, environments: { production: { ...whole.environments.production, ...given } } }
  const server = await standIn(() => ({ json }))
  try {
    const service = {
      values: { project: 'web', environment: 'production', flag: 'checkout' },
      env: { LAUNCHDARKLY_ACCESS_TOKEN: SECRET },
    }
    const read = await runRecipe('launchdarkly-exposure', 'flag.{{flag}}', service, server.url)
    expect(read).toEqual({ code: 0, output: `${prints}\n` })
  } finally {
    server.close()
  }
})
