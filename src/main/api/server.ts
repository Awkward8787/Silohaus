import http from 'node:http'
import type { ApiResult } from '../../shared/api/route'

export function startApiServer(
  port: number,
  handler: (request: { method: string; url: string; headers: Record<string, string | undefined>; body: string }) => Promise<ApiResult>
): Promise<{ port: number; close: () => Promise<void> }> {
  const server = http.createServer(async (request, response) => {
    const remote = request.socket.remoteAddress
    if (remote !== '127.0.0.1' && remote !== '::1' && remote !== '::ffff:127.0.0.1') {
      response.writeHead(403)
      response.end('Local only')
      return
    }
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(Buffer.from(chunk))
    try {
      const result = await handler({
        method: request.method ?? 'GET',
        url: request.url ?? '/',
        headers: request.headers as Record<string, string | undefined>,
        body: Buffer.concat(chunks).toString('utf8')
      })
      const payload = typeof result.body === 'string' ? result.body : JSON.stringify(result.body)
      response.writeHead(result.status, { 'content-type': result.contentType, 'cache-control': 'no-store' })
      response.end(payload)
    } catch (error) {
      response.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : 'Request failed' }))
    }
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      const address = server.address()
      resolve({
        port: typeof address === 'object' && address ? address.port : port,
        close: () => new Promise((done) => server.close(() => done()))
      })
    })
  })
}
