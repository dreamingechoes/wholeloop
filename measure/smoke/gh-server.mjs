// Answers every call of the fixture host from one process. The factory tests ask it thousands of
// questions, and starting Node for each took more time than everything else that they do.
import { createServer } from 'node:net'
import { answer } from './gh.mjs'

const FIELD = '\x1f'
const END = '\x1e'
// The only variables that an answer depends on, in the order in which gh-fast.sh sends them.
const NAMES = ['WL_SMOKE_PR', 'WL_SMOKE_TASKS', 'WL_SMOKE_FEEDBACK', 'WL_SMOKE_PREVIEW']

async function answered(request) {
  const [cwd, ...rest] = request.split(FIELD)
  const given = rest.slice(0, NAMES.length).map((value, at) => [NAMES[at], value])
  const env = { ...process.env, ...Object.fromEntries(given.filter(([, value]) => value)) }
  const { out, err, code } = await answer({ args: rest.slice(NAMES.length, -1), env, cwd })
  // What fails says it on the other stream, and no answer uses both.
  return `${code} ${err ? 'err' : 'out'}\n${err || out}`
}

const server = createServer((socket) => {
  let request = ''
  socket.setEncoding('utf8')
  socket.on('error', () => {})
  socket.on('data', (chunk) => {
    request += chunk
    if (!request.endsWith(END)) return
    answered(request.slice(0, -1)).then(
      (text) => socket.end(text),
      (error) => socket.end(`70 err\n${error.stack}\n`),
    )
  })
})
server.listen(0, '127.0.0.1', () => process.send?.(server.address().port))
// It lives as long as the run that started it, however that ends.
process.on('disconnect', () => process.exit(0))
