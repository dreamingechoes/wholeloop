// Serves the task list over HTTP on $PORT, with every title normalised by titles.js.
const http = require('node:http')
const title = require('./titles.js')

const tasks = []

http
  .createServer((request, response) => {
    const url = new URL(request.url, 'http://fixture')
    if (url.pathname === '/health') return response.end('ok')
    if (url.pathname === '/tasks' && request.method === 'POST') {
      tasks.push(title(url.searchParams.get('title') ?? ''))
      response.statusCode = 201
      return response.end(JSON.stringify(tasks.at(-1)))
    }
    if (url.pathname === '/tasks') {
      response.setHeader('content-type', 'application/json')
      return response.end(JSON.stringify(tasks))
    }
    response.statusCode = 404
    response.end()
  })
  .listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1')
