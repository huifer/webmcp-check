#!/usr/bin/env node
/**
 * verify-protocol-sources.js
 *
 * Guards the sync between `docs/webmcp-reference.md` and
 * `@webmcp-check/spec/src/capabilities.ts` (the `CHROME_VERSION_MATRIX`).
 *
 * Run: `pnpm verify:protocol` (exits non-zero on drift).
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const REPO_ROOT = path.resolve(__dirname, '..')
const REFERENCE_MD = path.join(REPO_ROOT, 'docs', 'webmcp-reference.md')
const CAPABILITIES_TS = path.join(REPO_ROOT, 'packages', 'spec', 'src', 'capabilities.ts')

function read(file) {
  return fs.readFileSync(file, 'utf8')
}

function extractMatrixFromMarkdown(md) {
  const rows = []
  const lines = md.split('\n')
  let inTable = false
  for (const line of lines) {
    if (line.trim().startsWith('| Milestone')) {
      inTable = true
      continue
    }
    if (inTable && line.trim().startsWith('|---')) continue
    if (inTable && line.trim().startsWith('|')) {
      const cells = line.split('|').map((c) => c.trim()).filter(Boolean)
      if (cells.length >= 2) {
        // Strip markdown backticks for comparison
        const version = cells[0].replace(/`/g, '')
        const change = cells[1].replace(/`/g, '')
        rows.push({ version, change })
      }
    }
    if (inTable && !line.trim().startsWith('|')) {
      inTable = false
    }
  }
  return rows
}

function extractMatrixFromTS(ts) {
  const rows = []
  // Match the CHROME_VERSION_MATRIX array literal entries
  const entryRegex = /\{\s*version:\s*['"](\d+)['"],\s*change:\s*['"]([^'"]+)['"]/g
  let match
  while ((match = entryRegex.exec(ts)) !== null) {
    rows.push({ version: match[1], change: match[2] })
  }
  return rows
}

function main() {
  const md = read(REFERENCE_MD)
  const ts = read(CAPABILITIES_TS)

  const mdMatrix = extractMatrixFromMarkdown(md)
  const tsMatrix = extractMatrixFromTS(ts)

  if (mdMatrix.length === 0) {
    console.error('No version table found in docs/webmcp-reference.md')
    return 1
  }
  if (tsMatrix.length === 0) {
    console.error('No CHROME_VERSION_MATRIX entries found in capabilities.ts')
    return 1
  }

  if (mdMatrix.length !== tsMatrix.length) {
    console.error(`Row count mismatch: markdown ${mdMatrix.length} vs TypeScript ${tsMatrix.length}`)
    return 1
  }

  let ok = true
  for (let i = 0; i < mdMatrix.length; i++) {
    const md = mdMatrix[i]
    const ts = tsMatrix[i]
    if (md.version !== ts.version || md.change !== ts.change) {
      console.error(`Row ${i + 1} drift:`)
      console.error(`   markdown: v${md.version} — ${md.change}`)
      console.error(`   TS:       v${ts.version} — ${ts.change}`)
      ok = false
    }
  }

  if (ok) {
    console.log(`Protocol reference synced (${mdMatrix.length} milestones)`)
    return 0
  }
  return 1
}

process.exit(main())