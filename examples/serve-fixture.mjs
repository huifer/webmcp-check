#!/usr/bin/env node
/**
 * serve-fixture.mjs — minimal static server for the fixture site.
 *
 * Usage: node serve-fixture.mjs [port]
 * Default port: 8788
 */

import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, 'fixture-site')
const PORT = Number.parseInt(process.argv[2] || '8788', 10)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
}

const server = http.createServer(async (req, res) => {
  try {
    let urlPath = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname)
    if (urlPath === '/') urlPath = '/index.html'

    const filePath = path.join(ROOT, urlPath)
    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' })
      res.end('Forbidden')
      return
    }

    const content = await fs.readFile(filePath)
    const ext = path.extname(filePath)
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      // Let the fixture pages work in non-secure contexts for testing
      'Access-Control-Allow-Origin': '*',
      // Allow WebMCP tools feature
      'Permissions-Policy': 'tools=(self)',
    })
    res.end(content)
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.end('Not Found')
  }
})

server.listen(PORT, () => {
  console.log(`Fixture site serving on http://localhost:${PORT}`)
  console.log('Pages:')
  console.log('  /             native fixture (4 tools)')
  console.log('  /polyfill.html    polyfill fixture (1 tool)')
  console.log('  /declarative.html source-only fixture (2 forms)')
  console.log('  /unsupported.html unsupported fixture (no WebMCP)')
  console.log('  /permissions-policy.html blocked by Permissions-Policy')
})