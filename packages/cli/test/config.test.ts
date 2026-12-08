import { describe, expect, it } from 'vitest'
import { loadConfig, findConfig, DEFAULT_CONFIG } from '../src/config'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

describe('config', () => {
  it('returns defaults when no config file exists', async () => {
    const config = await loadConfig('/nonexistent/path.yaml')
    expect(config).toEqual(DEFAULT_CONFIG)
  })

  it('loads config from file', async () => {
    const tmpDir = await fs.mkdtemp(path.join(__dirname, '..', 'config-test-'))
    const configPath = path.join(tmpDir, 'webmcp-check.yaml')
    await fs.writeFile(configPath, 'allowedTools:\n  - search\nrunDir: custom/runs\n', 'utf8')

    const config = await loadConfig(configPath)
    expect(config.allowedTools).toEqual(['search'])
    expect(config.runDir).toBe('custom/runs')
    expect(config.waitUntil).toBe('networkidle') // default preserved

    await fs.rm(tmpDir, { recursive: true })
  })

  it('finds config walking up directories', async () => {
    const tmpDir = await fs.mkdtemp(path.join(__dirname, '..', 'config-test-'))
    const subDir = path.join(tmpDir, 'sub', 'dir')
    await fs.mkdir(subDir, { recursive: true })

    const configPath = path.join(tmpDir, 'webmcp-check.yaml')
    await fs.writeFile(configPath, 'allowedTools: [found]', 'utf8')

    const found = await findConfig(subDir)
    expect(found).toBe(configPath)

    await fs.rm(tmpDir, { recursive: true })
  })

  it('returns null when no config found', async () => {
    const tmpDir = await fs.mkdtemp(path.join(__dirname, '..', 'config-test-'))
    const subDir = path.join(tmpDir, 'sub', 'dir')
    await fs.mkdir(subDir, { recursive: true })

    const found = await findConfig(subDir)
    expect(found).toBeNull()

    await fs.rm(tmpDir, { recursive: true })
  })
})