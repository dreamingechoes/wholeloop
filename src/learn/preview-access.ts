// Reaching a pull request's preview (#245). Hosting providers often put previews behind their own
// sign-in, and a check that reads the sign-in page fails on a change that works. So the preview
// is probed first, and a protected one is read through a loopback proxy that adds the header the
// person configured: every Success command then reaches it unchanged, whatever tool it uses.
import type { IncomingHttpHeaders } from 'node:http'

export type Access = 'open' | 'protected' | 'unreachable'

/**
 * Whether the preview's root answers without a sign-in: 401 or 403, or a redirect to another
 * host, means protected. A network failure is left to the checks, which report it themselves.
 */
export async function probePreview(
  origin: string,
  header?: { name: string; value: string },
): Promise<Access> {
  try {
    const response = await fetch(`${origin}/`, {
      redirect: 'manual',
      headers: header ? { [header.name]: header.value } : {},
      signal: AbortSignal.timeout(15_000),
    })
    await response.body?.cancel()
    if (response.status === 401 || response.status === 403) return 'protected'
    const location = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && location)
      return new URL(location, origin).host === new URL(origin).host ? 'open' : 'protected'
    return 'open'
  } catch {
    return 'unreachable'
  }
}

export interface PreviewProxy {
  origin: string
  stop(): Promise<void>
}

/** A proxy on the loopback interface that forwards to the preview with the header added. */
export async function startProxy(
  preview: string,
  header: { name: string; value: string },
): Promise<PreviewProxy> {
  const target = new URL(preview)
  // Loading HTTP takes a third of the time that a wl command needs to start, and only a protected
  // preview needs it.
  const http = await import('node:http')
  const send = target.protocol === 'https:' ? (await import('node:https')).request : http.request
  let self = ''
  const server = http.createServer((incoming, outgoing) => {
    const url = new URL(incoming.url ?? '/', target)
    const headers: IncomingHttpHeaders = { ...incoming.headers, host: target.host }
    headers[header.name] = header.value
    const upstream = send(url, { method: incoming.method, headers }, (response) => {
      const back = { ...response.headers }
      // A redirect within the preview stays on the proxy, so the header keeps being added.
      const location = back.location
      if (typeof location === 'string' && new URL(location, target).host === target.host) {
        const moved = new URL(location, target)
        back.location = `${self}${moved.pathname}${moved.search}${moved.hash}`
      }
      outgoing.writeHead(response.statusCode ?? 502, back)
      response.pipe(outgoing)
    })
    upstream.on('error', () => {
      if (!outgoing.headersSent) outgoing.writeHead(502)
      outgoing.end()
    })
    incoming.pipe(upstream)
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('The proxy has no loopback port.')
  self = `http://127.0.0.1:${address.port}`
  return {
    origin: self,
    stop: () =>
      new Promise<void>((done) => {
        server.closeAllConnections()
        server.close(() => done())
      }),
  }
}
