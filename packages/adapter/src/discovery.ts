/**
 * Main discovery orchestration.
 *
 * Runs the probes in order, assembles the result, and returns a plain
 * serializable discovery result. No I/O, no file writing — that's the CLI's job.
 */

import { chromium, type Browser, type Page, type LaunchOptions } from 'playwright';
import type {
  Capabilities,
  NormalizedTool,
  DiscoveredTool,
  RuntimeMode,
  Finding,
} from '@webmcp-check/spec';
import { normalizeTools, parseChromiumVersion, changesSince } from '@webmcp-check/spec';
import {
  CAPABILITIES_PROBE,
  EXTRACT_TOOLS_PROBE,
  WAIT_FOR_TOOLS_PROBE,
  DECLARATIVE_PROBE,
  PERMISSIONS_POLICY_PROBE,
} from './probes';
import { parseDeclarativeTools, type DeclarativeTool } from './declarative';
import { detectMode, modeExplanation } from './mode';

export interface DiscoveryConfig {
  url: string;
  /** Additional Playwright launch args (e.g. ['--enable-features=WebMCPTesting']). */
  launchArgs?: string[];
  /** Wait for network idle after navigation. */
  waitUntil?: 'load' | 'domcontentloaded' | 'networkidle';
  /** Extra wait after load for late registrations (ms). */
  settleWaitMs?: number;
  /** Run the declarative probe in-page as well (default true). */
  runDeclarativeInPage?: boolean;
}

export interface DiscoveryResult {
  mode: RuntimeMode;
  modeExplanation: string;
  url: string;
  finalUrl: string;
  startedAt: string;
  finishedAt: string;
  chromiumVersion: string | null;
  applicableChanges: ReturnType<typeof changesSince>;
  capabilities: Capabilities;
  tools: NormalizedTool[];
  declarativeTools: DeclarativeTool[];
  droppedToolCount: number;
  permissionsPolicy: { toolsAllowed: boolean };
  findings: Finding[];
}

/** Default configuration. */
export const DEFAULT_CONFIG: Required<Omit<DiscoveryConfig, 'url'>> = {
  launchArgs: ['--enable-features=WebMCPTesting'],
  waitUntil: 'networkidle',
  settleWaitMs: 800,
  runDeclarativeInPage: true,
};

/**
 * Run a full discovery against a URL.
 *
 * Returns a plain object (no browser handles). The caller is responsible for
 * closing the browser if it was created here.
 */
export async function discover(
  config: DiscoveryConfig,
  browser?: Browser
): Promise<{ result: DiscoveryResult; browser: Browser; closeBrowser: boolean }> {
  const startedAt = new Date().toISOString();
  const merged = { ...DEFAULT_CONFIG, ...config };
  const closeBrowser = !browser;

  if (!browser) {
    browser = await chromium.launch({
      headless: true,
      args: merged.launchArgs,
    });
  }

  const page = await browser.newPage();
  let finalUrl = config.url;

  try {
    // Inject Permissions-Policy to allow 'tools' feature for WebMCP
    await page.route('**/*', async route => {
      const response = await route.fetch();
      const headers = response.headers();
      // Only modify HTML responses
      const contentType = headers['content-type'] || '';
      if (contentType.includes('text/html')) {
        const body = await response.text();
        // Inject Permissions-Policy meta tag if not present
        if (!body.includes('Permissions-Policy') && !body.includes('permissions-policy')) {
          const metaTag = '<meta http-equiv="Permissions-Policy" content="tools=(self)">';
          const modifiedBody = body.replace('<head>', `<head>\n  ${metaTag}`);
          await route.fulfill({
            response,
            body: modifiedBody,
            headers: {
              ...headers,
              'content-length': String(Buffer.byteLength(modifiedBody, 'utf8')),
            },
          });
          return;
        }
      }
      await route.continue();
    });

    // Navigate
    await page.goto(config.url, { waitUntil: merged.waitUntil, timeout: 60000 });
    finalUrl = page.url();

    // Get UA for version parsing
    const userAgent = await page.evaluate(() => navigator.userAgent);
    const chromiumVersion = parseChromiumVersion(userAgent);

    // 1. Capabilities probe
    let capabilities = (await page.evaluate(CAPABILITIES_PROBE)) as Capabilities;
    capabilities.chromiumVersion = chromiumVersion ?? undefined;
    capabilities.userAgent = userAgent;

    // 2. Optional wait-for-tools (for SPA late registration)
    if (capabilities.hasWaitForToolsUntil && merged.settleWaitMs > 0) {
      await page.evaluate(WAIT_FOR_TOOLS_PROBE);
      // Re-read capabilities after wait
      capabilities = (await page.evaluate(CAPABILITIES_PROBE)) as Capabilities;
      capabilities.chromiumVersion = chromiumVersion ?? undefined;
      capabilities.userAgent = userAgent;
    }

    // 3. Tool surface extraction
    const { tools, dropped } = normalizeTools(await page.evaluate(EXTRACT_TOOLS_PROBE));

    // 4. Declarative scan (in-page)
    let declarativeTools: DeclarativeTool[] = [];
    if (merged.runDeclarativeInPage) {
      declarativeTools = (await page.evaluate(DECLARATIVE_PROBE)) as DeclarativeTool[];
    }

    // 5. Permissions-Policy
    const permissionsPolicy = (await page.evaluate(PERMISSIONS_POLICY_PROBE)) as {
      toolsAllowed: boolean;
    };

    // 6. If no in-page declarative, also scan HTML source (fallback)
    if (declarativeTools.length === 0) {
      const html = await page.content();
      declarativeTools = parseDeclarativeTools(html);
    }

    // 7. Mode detection
    const mode = detectMode({ capabilities, declarativeTools });
    const modeExplanationText = modeExplanation(mode, { capabilities, declarativeTools });

    // 8. Applicable version changes
    const applicableChanges = changesSince(chromiumVersion ?? undefined);

    // 9. Findings from capabilities/permissions
    const findings: Finding[] = [];
    if (!capabilities.secureContext) {
      findings.push({
        code: 'PAGE_NOT_SECURE_CONTEXT',
        severity: 'error',
        tool: null,
        message: 'Page is not a secure context (HTTPS required for WebMCP).',
        suggestion: 'Serve the page over HTTPS or use localhost.',
      });
    }
    if (!permissionsPolicy.toolsAllowed) {
      findings.push({
        code: 'PERMISSIONS_POLICY_BLOCKS_TOOLS',
        severity: 'error',
        tool: null,
        message: 'Permissions-Policy disables the "tools" feature for this document.',
        suggestion:
          'Remove `Permissions-Policy: tools=()` or delegate with `allow="tools"` on iframes.',
      });
    }

    const finishedAt = new Date().toISOString();

    const result: DiscoveryResult = {
      mode,
      modeExplanation: modeExplanationText,
      url: config.url,
      finalUrl,
      startedAt,
      finishedAt,
      chromiumVersion: chromiumVersion ?? null,
      applicableChanges,
      capabilities,
      tools,
      declarativeTools,
      droppedToolCount: dropped,
      permissionsPolicy,
      findings,
    };

    return { result, browser, closeBrowser };
  } catch (err) {
    if (closeBrowser) await browser.close();
    throw err;
  }
}

/**
 * Run discovery with automatic browser lifecycle.
 * Convenience wrapper for the CLI.
 */
export async function discoverAuto(config: DiscoveryConfig): Promise<DiscoveryResult> {
  const { result, browser, closeBrowser } = await discover(config);
  if (closeBrowser) await browser.close();
  return result;
}
