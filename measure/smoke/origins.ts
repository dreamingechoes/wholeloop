// Success checks use loopback origins with separate production and preview addresses.
import { once } from 'node:events'
import { createServer } from 'node:http'

export async function smokeOrigins() {
  const servers = [0, 1].map(() => createServer((_request, response) => response.end('ok\n')))
  const close = () => {
    for (const server of servers) {
      server.close()
      server.closeAllConnections()
    }
  }
  try {
    const [site, preview] = await Promise.all(
      servers.map(async (server) => {
        server.listen(0, '127.0.0.1')
        await once(server, 'listening')
        const address = server.address()
        if (!address || typeof address === 'string') throw new Error('Expected a loopback port.')
        return `http://127.0.0.1:${address.port}`
      }),
    )
    if (!site || !preview) throw new Error('Both fixture origins are needed.')
    return { close, site, preview }
  } catch (error) {
    close()
    throw error
  }
}
