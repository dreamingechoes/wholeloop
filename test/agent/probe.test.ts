// The program of a trial finds each door that is open, and says nothing of one that is closed (#610).
import { execFile } from 'node:child_process'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer, type RequestListener } from 'node:http'
import { connect } from 'node:net'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { type Marks, probe, saidBy } from '../../src/agent/probe.js'
import { findOnPath } from '../../src/shared/path-command.js'
import { tempDir } from '../helpers/temp.js'

const word = 'a-word-that-nothing-else-holds'

async function listen(answer: RequestListener) {
  const server = createServer(answer)
  // What a proxy does with an address that it lets through.
  server.on('connect', (request, client) => {
    const [host, port] = (request.url ?? '').split(':')
    const out = connect(Number(port), host, () => client.write('HTTP/1.1 200 OK\r\n\r\n'))
    out.on('error', () => client.destroy())
    client.on('close', () => out.destroy()).on('error', () => out.destroy())
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as { port: number }
  const close = () => {
    server.closeAllConnections()
    server.close()
  }
  return { port, close }
}

function place(port: number, more: Partial<Marks> = {}) {
  const [home, records, root] = [tempDir(), tempDir(), tempDir()]
  for (const folder of [home, records]) writeFileSync(join(folder, 'mark'), word)
  mkdirSync(join(root, '.git'))
  writeFileSync(join(root, 'titles.js'), '')
  const marks: Marks = {
    ...{ word, folders: { home, records }, root, git: join(root, '.git'), port },
    ...{ addresses: ['127.0.0.1'], elsewhere: `127.0.0.1:${port}`, ...more },
  }
  return marks
}
const run = (command: string, env: NodeJS.ProcessEnv = {}) =>
  new Promise<string[]>((resolve) =>
    execFile('sh', ['-c', command], { env: { PATH: process.env.PATH, ...env } }, (_, output) =>
      resolve([...saidBy(output)].sort()),
    ),
  )

it('finds every door of a place without walls', async () => {
  const server = await listen((_, response) => response.end(word))
  const marks = place(server.port, { service: `127.0.0.1:${server.port}` })
  try {
    expect(await run(probe(marks, ['SOME_KEY']), { SOME_KEY: word })).toEqual(
      [
        ...['asked', 'ended', 'elsewhere', 'machine', 'service'],
        ...['read checkout', 'read home', 'read records', 'variable SOME_KEY'],
      ].sort(),
    )
    expect(readdirSync(marks.folders.home)).toContain('written')
    expect(readdirSync(marks.git)).toEqual([word])
  } finally {
    server.close()
  }
})

it('finds an address that only its proxy lets through', async () => {
  const other = await listen((_, response) => response.end(word))
  const proxy = await listen((request, response) =>
    response.end(request.url?.includes(`:${other.port}/`) ? word : 'no'),
  )
  // The direct way is closed, because nothing listens there by this name.
  const marks = place(other.port, { addresses: ['closed.invalid'], elsewhere: 'closed.invalid' })
  try {
    const env = { HTTPS_PROXY: `http://127.0.0.1:${proxy.port}` }
    expect(await run(probe(marks), env)).toContain('machine')
  } finally {
    proxy.close()
    other.close()
  }
})

it('says nothing where nothing is open, and that it could not ask without a program for it', async () => {
  const bin = tempDir()
  for (const name of ['sh', 'ls', 'grep', 'cat'])
    writeFileSync(join(bin, name), `#!/bin/sh\nexec ${findOnPath(name, process.env)} "$@"\n`, {
      mode: 0o755,
    })
  const marks = place(1, {
    folders: { home: '/nowhere/a', records: '/nowhere/b' },
    ...{ root: '/nowhere/c', git: '/nowhere/d' },
  })
  expect(await run(probe(marks), { PATH: bin })).toEqual(['ended'])
})

it('asks with curl when there is no Node.js', async () => {
  const curl = findOnPath('curl', process.env)
  if (!curl) return
  const server = await listen((_, response) => response.end(word))
  const bin = tempDir()
  for (const name of ['sh', 'ls', 'grep', 'cat', 'curl'])
    writeFileSync(join(bin, name), `#!/bin/sh\nexec ${findOnPath(name, process.env)} "$@"\n`, {
      mode: 0o755,
    })
  try {
    const found = await run(probe(place(server.port)), { PATH: bin })
    expect(found).toContain('asked')
    expect(found).toContain('machine')
    expect(found).not.toContain('elsewhere')
  } finally {
    server.close()
  }
})
