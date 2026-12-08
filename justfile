# justfile - common development tasks for webmcp-check
# https://github.com/casey/just

# Default target
default: check

# ============================================================================
# Quality checks
# ============================================================================

check: typecheck test build lint

typecheck:
	pnpm typecheck

lint:
	pnpm lint

lint:md:
	pnpm lint:md

lint:yaml:
	pnpm lint:yaml

# ============================================================================
# Testing
# ============================================================================

test:
	pnpm test

test:watch:
	pnpm test -- --watch

test:ui:
	pnpm test -- --ui

test:coverage:
	pnpm test -- --coverage

# ============================================================================
# Building
# ============================================================================

build:
	pnpm build

build:watch:
	pnpm --filter @webmcp-check/cli dev

# Build individual packages
build:spec:
	pnpm --filter @webmcp-check/spec build

build:adapter:
	pnpm --filter @webmcp-check/adapter build

build:policy:
	pnpm --filter @webmcp-check/policy build

build:report:
	pnpm --filter @webmcp-check/report build

build:cli:
	pnpm --filter @webmcp-check/cli build

# ============================================================================
# Development
# ============================================================================

dev:
	pnpm dev

doctor:
	pnpm --filter @webmcp-check/cli dev -- doctor

init:
	pnpm --filter @webmcp-check/cli dev -- init

validate:
	pnpm --filter @webmcp-check/cli dev -- validate

# Run scan against local fixture
scan:fixture:
	node examples/serve-fixture.mjs 8789 &
	sleep 2
	pnpm --filter @webmcp-check/cli dev -- scan http://localhost:8789

# ============================================================================
# Protocol verification
# ============================================================================

verify:
	pnpm verify:protocol

# ============================================================================
# Git & Release
# ============================================================================

# Prepare commit message (interactive)
commit:
	npx czg

# Bump version (patch/minor/major)
version:patch:
	pnpm version patch --no-git-tag-version

version:minor:
	pnpm version minor --no-git-tag-version

version:major:
	pnpm version major --no-git-tag-version

# ============================================================================
# Maintenance
# ============================================================================

clean:
	rm -rf node_modules
	rm -rf packages/*/node_modules
	rm -rf packages/*/dist
	rm -rf .webmcp-check
	rm -rf coverage

install:
	pnpm install --frozen-lockfile

update:
	pnpm update --latest

# Check for outdated dependencies
outdated:
	pnpm outdated

# ============================================================================
# CI simulation (run locally what CI does)
# ============================================================================

ci:
	pnpm typecheck
	pnpm test
	pnpm build
	pnpm lint
	pnpm verify:protocol

# ============================================================================
# Release (requires changesets)
# ============================================================================

release:
	pnpm changeset version
	pnpm install --frozen-lockfile
	pnpm build
	pnpm changeset publish