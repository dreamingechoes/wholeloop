// What every recipe that reads from a service has to survive (#629). A stand-in answers for the service, and a
// recipe says what it needs from it. The type asks for every case, so none can be left out in silence.
import { once } from 'node:events'
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import { delimiter, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { withValues } from '../../src/integrations/recipes.js'
import { runCommand } from '../../src/shared/process.js'
import { tempDir } from '../helpers/temp.js'

/** Kept out of every output. The stand-in repeats it in each answer that is not good. */
export const SECRET = 'stand-in-secret-9f2c'
export type Mode = 'good' | 'refused' | 'failed' | 'strange'

export interface Asked {
  method: string
  /** The address that the recipe asked for, with its real host. */
  url: URL
  headers: IncomingMessage['headers']
  body: unknown
}
export interface Answer {
  status?: number
  headers?: Record<string, string>
  json: unknown
}
export interface Definition {
  variables: Record<string, string>
  bindings: Record<string, { source: string }>
}
export interface Service {
  /** The recipe itself, when it is not one of the folder. */
  recipe?: Definition
  /** The point whose command is tried. */
  point: string
  values?: Record<string, string>
  /** What the person sets. Every variable that the recipe declares has to be here. */
  env: Record<string, string>
  /** What wl gives to this command alone. */
  given?: Record<string, string>
  /** What the service says when all is well. The recipe asks again until there is nothing more. */
  answer: (asked: Asked) => Answer
  /** What the command prints then. */
  prints: unknown
  /** How many requests the reading needs, when it comes in pages. The reason when it never does. */
  pages: number | string
  /** Why an answer of another shape cannot be told apart, for a recipe that reads any answer. */
  strange?: string
}

/** Sends every request of a recipe to the stand-in, so that a recipe needs no address for its tests. */
const PRELOAD = `const real = globalThis.fetch
globalThis.fetch = (address, options = {}) => {
  const url = new URL(address)
  return real(new URL(url.pathname + url.search, process.env.WHOLELOOP_TEST_SERVICE), {
    ...options,
    headers: { ...options.headers, 'x-asked-host': url.host },
  })
}
`

/** A flag of LaunchDarkly, with the weight of true in thousandths of a percent. */
export const launchDarklyFlag = (weight: number, on = true) => ({
  key: 'checkout',
  variations: [
    { _id: 'id-true', value: true },
    { _id: 'id-false', value: false },
  ],
  environments: {
    production: {
      ...{ on, offVariation: 1, rules: [], targets: [] },
      fallthrough: {
        rollout: {
          variations: [
            { variation: 0, weight },
            { variation: 1, weight: 100_000 - weight },
          ],
        },
      },
    },
  },
})

export const recipeNamed = (name: string): Definition =>
  JSON.parse(readFileSync(join('recipes', name, 'recipe.json'), 'utf8'))

export async function standIn(answer: (asked: Asked) => Answer, mode: Mode = 'good') {
  const asked: Asked[] = []
  const server = createServer(async (request, response) => {
    let text = ''
    for await (const part of request) text += part
    const host = request.headers['x-asked-host'] ?? request.headers.host
    const one: Asked = {
      method: request.method ?? '',
      url: new URL(request.url ?? '/', `https://${host}`),
      headers: request.headers,
      body: text ? JSON.parse(text) : undefined,
    }
    asked.push(one)
    const say = (status: number, body: string, headers: Record<string, string> = {}) =>
      response.writeHead(status, headers).end(body)
    if (mode === 'refused') return say(401, JSON.stringify({ message: SECRET }))
    if (mode === 'failed') return say(500, SECRET)
    if (mode === 'strange') return say(200, `<html>${SECRET}</html>`)
    const { status = 200, headers, json } = answer(one)
    say(status, typeof json === 'string' ? json : JSON.stringify(json), headers)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a loopback port.')
  return { asked, url: `http://127.0.0.1:${address.port}`, close: () => server.close() }
}

/** The environment in which every Node.js process asks the stand-in and nobody else. */
export function towards(url: string): NodeJS.ProcessEnv {
  const preload = join(tempDir('wl-recipe-'), 'stand-in.mjs')
  writeFileSync(preload, PRELOAD)
  return { NODE_OPTIONS: `--import=${pathToFileURL(preload)}`, WHOLELOOP_TEST_SERVICE: url }
}

/** Runs one command of a recipe as wl does, against a stand-in. */
export async function runRecipe(
  recipe: string | Definition,
  point: string,
  service: Pick<Service, 'env' | 'values'>,
  url: string,
  extra: NodeJS.ProcessEnv = {},
) {
  const folder = tempDir('wl-recipe-')
  const { bindings } = typeof recipe === 'string' ? recipeNamed(recipe) : recipe
  const source = bindings[point]?.source ?? ''
  const env = Object.fromEntries(
    Object.entries({ ...service.env, ...extra }).map(([key, value]) => [
      key,
      value?.replace('<service>', url),
    ]),
  )
  const result = await runCommand(withValues(source, service.values ?? {}), {
    cwd: folder,
    env: {
      ...{ PATH: [dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter), HOME: folder },
      ...towards(url),
      ...env,
    },
    timeoutMs: 120_000,
  })
  return { code: result.exitCode, output: result.output }
}
