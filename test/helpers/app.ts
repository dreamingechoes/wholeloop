// A small app for criteria checked by app command (#411): a task list over HTTP and a probe.

/** A task list served over HTTP, with titles normalised by titles.js. */
export const SERVER = `const http = require('node:http')
const { appendFileSync } = require('node:fs')
const title = require('./titles.js')
const tasks = []
if (process.env.APP_LOG) appendFileSync(process.env.APP_LOG, process.pid + ' ' + process.env.PORT + '\\n')
http
  .createServer((request, response) => {
    const url = new URL(request.url, 'http://fixture')
    if (url.pathname === '/health') return response.end('ok')
    if (url.pathname === '/tasks' && request.method === 'POST') {
      tasks.push(title(url.searchParams.get('title') ?? ''))
      return response.end('added')
    }
    if (url.pathname === '/tasks') return response.end(JSON.stringify(tasks))
    if (url.pathname === '/title') return response.end(title(url.searchParams.get('value') ?? ''))
    response.statusCode = 404
    response.end()
  })
  .listen(Number(process.env.PORT), process.env.HOST)
`

/** Requests a path from the running app and exits 0 when the body is the expected text. */
export const PROBE = `const [method, path, expected] = process.argv.slice(2)
const response = await fetch(process.env.WHOLELOOP_APP_URL + path, { method })
const text = await response.text()
if (text !== expected) {
  console.error('expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(text))
  process.exit(1)
}
`
