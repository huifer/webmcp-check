import { defineConfig } from 'tsup'

// Bundle all local workspace packages into a single distributable CLI file.
// Playwright stays external because it ships native browser binaries and must be
// resolved from the user's own installation at runtime.
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  splitting: false,
  dts: false,
  external: ['playwright', 'playwright-core'],
  noExternal: [/^@webmcp-check\//],
})
