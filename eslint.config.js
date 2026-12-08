import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

// Rules that exist in TypeScript ESLint but not in base ESLint
const tsOnlyRules = new Set([
  'no-unassigned-vars',
  'no-unused-vars',
  'preserve-caught-error',
  'no-unused-private-class-members',
  'no-loss-of-precision',
  'no-constant-binary-expression',
  'no-empty-static-block',
  'no-empty-pattern',
]);

// Create base config with only rules that exist in base ESLint
const baseRules = Object.fromEntries(
  Object.entries(js.configs.recommended.rules || {}).filter(([k]) => !tsOnlyRules.has(k))
);
const baseConfig = { ...js.configs.recommended, rules: baseRules };

export default tseslint.config(
  // Ignores must come first
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      '.webmcp-check/**',
      'coverage/**',
      'pnpm-lock.yaml',
      '*.config.js',
      '*.config.mjs',
      'scripts/**',
      '.github/**',
      'examples/**',
      '**/*.d.ts',
    ],
  },
  baseConfig,
  ...tseslint.configs.recommended,
  prettier,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-namespace': 'off',
      'no-console': ['warn', { allow: ['warn', 'error', 'log', 'info'] }],
      'no-useless-assignment': 'warn',
      'no-useless-escape': 'warn',
    },
  },
  // CLI package - allow console.log, console.info
  {
    files: ['packages/cli/**/*.ts'],
    rules: {
      'no-console': 'off',
    },
  }
);
