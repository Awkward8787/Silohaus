import http from 'node:http'
import net from 'node:net'
import { once } from 'node:events'
import { describe, expect, it } from 'vitest'
import { fetchViaForwarder, startForwarder } from './forwarder'

async function listen(server: http.Server): Promise<number> {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  return typeof address === 'object' && address ? address.port : 0
}

describe('forwarder', () => {
  it('fails closed when the upstream proxy is down', async () => {
    const target = http.createServer((_req, res) => {
      res.end('direct')
    })
    const port = await listen(target)
    const forwarder = await startForwarder('http://127.0.0.1:1')
    try {
      await expect(fetchViaForwarder(forwarder.port, `http://127.0.0.1:${port}/`, 1500, forwarder.token)).rejects.toThrow()
    } finally {
      await forwarder.close()
      target.close()
    }
  })

  it('adds upstream credentials without giving them to the caller', async () => {
    const target = http.createServer((_req, res) => res.end('ok'))
    const targetPort = await listen(target)
    const expected = `Basic ${Buffer.from('ada:secret-pass').toString('base64')}`
    const upstream = http.createServer()
    upstream.on('connect', (req, socket) => {
      if (req.headers['proxy-authorization'] !== expected) {
        socket.write('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n')
        socket.end()
        return
      }
      const [host, portText] = String(req.url).split(':')
      const remote = net.connect(Number(portText), host, () => {
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        remote.pipe(socket)
        socket.pipe(remote)
      })
      remote.on('error', () => socket.end())
    })
    const upstreamPort = await listen(upstream)
    const forwarder = await startForwarder(`http://ada:secret-pass@127.0.0.1:${upstreamPort}`)
    try {
      const response = await fetchViaForwarder(forwarder.port, `http://127.0.0.1:${targetPort}/hello`, 2000, forwarder.token)
      expect(response.status).toBe(200)
      expect(response.body).toBe('ok')
    } finally {
      await forwarder.close()
      upstream.close()
      target.close()
    }
  })
})
