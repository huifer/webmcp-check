import { chromium, type Browser, type BrowserContext, type Frame, type Page } from 'playwright';
import { FindingCode, finding } from '@webmcp-check/core';
import type { BrowserInfo, DeclarativeForm, DiscoveryResult, Finding, RuntimeMode, ToolDescriptor } from '@webmcp-check/core';
import { checkNavigationUrl, checkRedirectTarget, readAnnotations, type OriginPolicy } from '@webmcp-check/security-policy';

export interface AdapterOptions extends OriginPolicy {
  timeoutMs?: number;
  navigationTimeoutMs?: number;
  /** RFC 8.1 FR-DISC-008: how long to wait for asynchronous tool registration. */
  toolsReadyTimeoutMs?: number;
  /** RFC 15.1: the mode the user requires for this run. */
  requiredMode?: 'native-required' | 'polyfill-allowed' | 'source-only';
}

export interface AdapterResult extends DiscoveryResult {
  /** Live handles used by the journey runner to execute an explicitly listed tool. */
  page?: Page;
  context?: BrowserContext;
  browserInstance?: Browser;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_NAVIGATION_TIMEOUT_MS = 20_000;
const DEFAULT_TOOLS_READY_TIMEOUT_MS = 10_000;
const MAX_TOOLS = 500;
const MAX_SCHEMA_BYTES = 64_000;

/**
 * RFC 8.1 FR-DISC-006 / 11.5: a stable snapshot is collected after the page load and
 * after the tool registry settles. `document.modelContext.getTools()` returns metadata
 * only; `executeTool` is never invoked during discovery.
 */
async function collectFrameTools(frame: Frame, timeoutMs: number, frameLabel: string): Promise<{ tools: ToolDescriptor[]; forms: DeclarativeForm[]; capabilities: DiscoveryResult['capabilities'] }> {
    const collected = await frame.evaluate(async (timeout) => {
    type NativeTool = {
      name?: unknown; title?: unknown; description?: unknown;
      inputSchema?: unknown; outputSchema?: unknown; origin?: unknown; annotations?: unknown;
    };
    type NativeContext = {
      getTools?: () => Promise<NativeTool[]>;
      executeTool?: unknown;
      registerTool?: unknown;
      waitForToolsUntil?: unknown;
    };
    const capabilities = {
      hasModelContext: false,
      hasGetTools: false,
      hasExecuteTool: false,
      hasRegisterTool: false,
      hasWaitForToolsUntil: false,
    };
    const tools: Array<{ name: string; title?: string; description?: string; inputSchema?: unknown; outputSchema?: unknown; annotations?: unknown; origin?: string }> = [];

    const context = (document as Document & { modelContext?: NativeContext }).modelContext;
    if (context) {
      capabilities.hasModelContext = true;
      capabilities.hasGetTools = typeof context.getTools === 'function';
      capabilities.hasExecuteTool = typeof context.executeTool === 'function';
      capabilities.hasRegisterTool = typeof context.registerTool === 'function';
      capabilities.hasWaitForToolsUntil = typeof context.waitForToolsUntil === 'function';
      const marker = (document as Document & { __webmcpPolyfill__?: { version?: string } }).__webmcpPolyfill__;
      if (marker?.version) (capabilities as typeof capabilities & { polyfill: string }).polyfill = marker.version;

      if (capabilities.hasGetTools) {
        try {
          const nativeTools = await Promise.race([
            context.getTools!(),
            new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error('tool discovery timeout')), timeout)),
          ]);
          if (Array.isArray(nativeTools)) {
            for (const tool of nativeTools.slice(0, 500)) {
              if (!tool || typeof tool !== 'object') continue;
              const name = typeof tool.name === 'string' ? tool.name.slice(0, 256) : '';
              if (!name) continue;
              const description = typeof tool.description === 'string' ? tool.description.slice(0, 4000) : undefined;
              const title = typeof tool.title === 'string' ? tool.title.slice(0, 512) : undefined;
              const parseSchema = (raw: unknown): unknown => {
                if (raw === null || raw === undefined) return undefined;
                try {
                  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
                  const serialized = JSON.stringify(parsed);
                  return serialized && serialized.length <= 65536 ? parsed : undefined;
                } catch {
                  return undefined;
                }
              };
              tools.push({
                name,
                ...(title ? { title } : {}),
                ...(description ? { description } : {}),
                ...(parseSchema(tool.inputSchema) === undefined ? {} : { inputSchema: parseSchema(tool.inputSchema) }),
                ...(parseSchema(tool.outputSchema) === undefined ? {} : { outputSchema: parseSchema(tool.outputSchema) }),
                ...(tool.annotations && typeof tool.annotations === 'object' ? { annotations: tool.annotations } : {}),
                ...(typeof tool.origin === 'string' ? { origin: tool.origin.slice(0, 512) } : {}),
              });
            }
          }
        } catch {
          // Capability detection still reports the API surface; the snapshot stays partial.
        }
      }
    }

    const forms: Array<{ toolName: string; description?: string; method?: string; action?: string; fields: Array<{ name: string; type: string; required: boolean; description?: string }>; location: string }> = [];
    for (const [index, form] of Array.from(document.querySelectorAll<HTMLFormElement>('form[toolname]')).slice(0, 200).entries()) {
      const toolName = form.getAttribute('toolname')?.trim();
      if (!toolName) continue;
      const fields: Array<{ name: string; type: string; required: boolean; description?: string }> = [];
      for (const element of Array.from(form.elements).slice(0, 200)) {
        if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement)) continue;
        if (!element.name || element.disabled || element.type === 'submit' || element.type === 'button' || element.type === 'reset') continue;
        const type = element instanceof HTMLInputElement && element.type === 'checkbox' ? 'boolean'
          : element instanceof HTMLInputElement && ['number', 'range'].includes(element.type) ? 'number' : 'string';
        const description = element.getAttribute('toolparamdescription') ?? element.getAttribute('aria-label') ?? undefined;
        fields.push({
          name: element.name.slice(0, 256),
          type,
          required: element.required,
          ...(description ? { description: description.slice(0, 2000) } : {}),
        });
      }
      const description = form.getAttribute('tooldescription') ?? form.getAttribute('aria-label') ?? undefined;
      forms.push({
        toolName: toolName.slice(0, 256),
        ...(description ? { description: description.slice(0, 4000) } : {}),
        ...(form.getAttribute('method') ? { method: form.getAttribute('method')!.toUpperCase() } : {}),
        ...(form.getAttribute('action') ? { action: form.getAttribute('action')! } : {}),
        fields,
        location: form.id ? `form#${String(form.id).slice(0, 256)}` : `form[toolname]:nth-of-type(${index + 1})`,
      });
    }

    return { capabilities, tools, forms } as { capabilities: typeof capabilities & { polyfill?: string }; tools: typeof tools; forms: typeof forms };
  }, timeoutMs);

  const origin = (() => {
    try {
      return new URL(frame.url()).origin;
    } catch {
      return undefined;
    }
  })();

  const tools: ToolDescriptor[] = collected.tools.map((tool, index) => {
    const { annotations, unknown } = readAnnotations(tool.annotations);
    return {
      name: tool.name,
      ...(tool.title ? { title: tool.title } : {}),
      ...(tool.description ? { description: tool.description } : {}),
      ...(tool.inputSchema === undefined ? {} : { inputSchema: tool.inputSchema }),
      ...(tool.outputSchema === undefined ? {} : { outputSchema: tool.outputSchema }),
      ...(annotations ? { annotations } : {}),
      source: 'model-context',
      // RFC 8.1 FR-DISC-007: the owning origin is recorded so same-name tools
      // from different frames are never merged.
      location: `${frameLabel} · document.modelContext.getTools()[${index}]${origin ? `@${origin}` : ''}`,
      ...(origin ? { origin } : {}),
      ...(unknown.length ? {} : {}),
    };
  });

  const forms: DeclarativeForm[] = collected.forms.map((form) => ({
    toolName: form.toolName,
    ...(form.description ? { description: form.description } : {}),
    ...(form.method ? { method: form.method } : {}),
    ...(form.action ? { action: form.action } : {}),
    fields: form.fields,
    location: form.location,
  }));

  return { tools, forms, capabilities: collected.capabilities };
}

/**
 * Discover the WebMCP surface of one explicitly authorized target URL.
 *
 * The runner never scans a network, never probes other hosts, and never invokes a
 * tool while discovering.
 */
export async function discover(rawUrl: string, options: AdapterOptions = {}): Promise<AdapterResult> {
  const policy: OriginPolicy = { allowedOrigins: options.allowedOrigins ?? [] };
  const initialCheck = checkNavigationUrl(rawUrl, policy);
  if (!initialCheck.allowed || !initialCheck.url) {
    return {
      mode: 'unsupported',
      target: { requestedUrl: rawUrl, finalUrl: rawUrl, origin: '' },
      browser: { name: 'chromium', version: 'unknown' },
      tools: [],
      declarativeForms: [],
      findings: [initialCheck.finding!],
      capabilities: { hasModelContext: false, hasGetTools: false, hasExecuteTool: false, hasRegisterTool: false, hasWaitForToolsUntil: false },
    };
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const navigationTimeoutMs = options.navigationTimeoutMs ?? DEFAULT_NAVIGATION_TIMEOUT_MS;
  const toolsReadyTimeoutMs = options.toolsReadyTimeoutMs ?? DEFAULT_TOOLS_READY_TIMEOUT_MS;

  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false });
    const page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);

    const consoleErrors: string[] = [];
    page.on('pageerror', (error) => { if (consoleErrors.length < 20) consoleErrors.push(error.message.slice(0, 500)); });

    // RFC 14.3: only same-origin GET/HEAD requests are allowed, so a scan cannot
    // turn into an SSRF or a write request against the target.
    await page.route('**/*', async (route) => {
      const request = route.request();
      const check = checkNavigationUrl(request.url(), policy);
      const method = request.method().toUpperCase();
      if (!check.allowed || check.url?.origin !== initialCheck.url!.origin || !['GET', 'HEAD'].includes(method)) {
        await route.abort('blockedbyclient');
        return;
      }
      await route.continue();
    });
    context.routeWebSocket('**/*', (socket) => socket.close());

    const response = await page.goto(initialCheck.url.href, { waitUntil: 'domcontentloaded', timeout: navigationTimeoutMs });
    const landed = checkRedirectTarget(page.url(), policy, initialCheck.url.origin);
    if (!landed.allowed) {
      await browser.close();
      return {
        mode: 'unsupported',
        target: { requestedUrl: rawUrl, finalUrl: page.url(), origin: landed.url?.origin ?? '' },
        browser: { name: 'chromium', version: browser.version() },
        tools: [],
        declarativeForms: [],
        findings: [landed.finding!],
        capabilities: { hasModelContext: false, hasGetTools: false, hasExecuteTool: false, hasRegisterTool: false, hasWaitForToolsUntil: false },
      };
    }

    const browserInfo: BrowserInfo = {
      name: 'chromium',
      version: browser.version(),
      userAgent: await page.evaluate(() => navigator.userAgent),
    };

    // RFC 8.1 FR-DISC-006: give the page a chance to finish registering tools.
    await page.waitForTimeout(Math.min(1500, toolsReadyTimeoutMs));

    const tools: ToolDescriptor[] = [];
    const declarativeForms: DeclarativeForm[] = [];
    const findings: Finding[] = [];
    let capabilities: DiscoveryResult['capabilities'] = {
      hasModelContext: false, hasGetTools: false, hasExecuteTool: false, hasRegisterTool: false, hasWaitForToolsUntil: false,
    };

    for (const [frameIndex, frame] of page.frames().entries()) {
      const frameLabel = `frame[${frameIndex}]`;
      const frameResult = await collectFrameTools(frame, toolsReadyTimeoutMs, frameLabel);
      capabilities = {
        hasModelContext: capabilities.hasModelContext || frameResult.capabilities.hasModelContext,
        hasGetTools: capabilities.hasGetTools || frameResult.capabilities.hasGetTools,
        hasExecuteTool: capabilities.hasExecuteTool || frameResult.capabilities.hasExecuteTool,
        hasRegisterTool: capabilities.hasRegisterTool || frameResult.capabilities.hasRegisterTool,
        hasWaitForToolsUntil: capabilities.hasWaitForToolsUntil || frameResult.capabilities.hasWaitForToolsUntil,
        ...(frameResult.capabilities.polyfill ? { polyfill: frameResult.capabilities.polyfill } : {}),
      };
      for (const tool of frameResult.tools) {
        // FR-DISC-007: same-name tools from different frames or origins stay separate.
        const duplicate = tools.find((existing) => existing.name === tool.name && existing.location === tool.location);
        if (!duplicate) tools.push(tool);
      }
      declarativeForms.push(...frameResult.forms);
    }

    const mode: RuntimeMode = capabilities.hasModelContext
      ? (capabilities.polyfill ? 'polyfill' : 'native')
      : (declarativeForms.length ? 'source-only' : 'unsupported');

    if (mode === 'unsupported') {
      findings.push(finding(
        FindingCode.MODE_UNSUPPORTED,
        'warning',
        'The page exposes no WebMCP API and no declarative tool markup, so tool discovery is unsupported in this browser.',
        'document',
        undefined,
        'Confirm the browser supports the WebMCP API, or ship a documented polyfill and retest in polyfill mode.',
      ));
    }
    if (mode === 'polyfill') {
      findings.push(finding(
        FindingCode.DISCOVERY_PARTIAL,
        'info',
        `A polyfill (${capabilities.polyfill ?? 'unknown version'}) provided the WebMCP surface. A polyfill result does not prove native browser interoperability.`,
        'document.modelContext',
        capabilities.polyfill,
      ));
    }
    if (tools.length === 0 && mode !== 'unsupported') {
      findings.push(finding(
        FindingCode.DISCOVERY_EMPTY,
        'warning',
        'The WebMCP API is available but no tools were registered.',
        'document.modelContext.getTools',
      ));
    }
    if (consoleErrors.length > 0) {
      findings.push(finding(
        FindingCode.DISCOVERY_PARTIAL,
        'info',
        `The page raised ${consoleErrors.length} uncaught error(s) while loading.`,
        'page.errors',
        consoleErrors[0],
      ));
    }

    const target = {
      requestedUrl: rawUrl,
      finalUrl: page.url(),
      origin: landed.url?.origin ?? initialCheck.url.origin,
      title: await page.title(),
      ...(response ? { httpStatus: response.status() } : {}),
    };

    return {
      mode,
      target,
      browser: browserInfo,
      tools,
      declarativeForms,
      findings,
      capabilities,
      page,
      context,
      browserInstance: browser,
    } satisfies AdapterResult;
  } catch (error) {
    await browser?.close().catch(() => undefined);
    const timedOut = error instanceof Error && /timeout/i.test(error.message);
    const code = timedOut ? FindingCode.NAVIGATION_TIMEOUT : FindingCode.NAVIGATION_FAILED;
    const message = timedOut
      ? 'Browser navigation or discovery exceeded the configured timeout.'
      : 'Browser navigation or discovery failed.';
    const evidence = error instanceof Error ? error.message.slice(0, 600) : undefined;
    return {
      mode: 'unsupported',
      target: { requestedUrl: rawUrl, finalUrl: rawUrl, origin: initialCheck.url.origin },
      browser: { name: 'chromium', version: 'unknown' },
      tools: [],
      declarativeForms: [],
      findings: [finding(code, 'error', message, 'navigation', evidence)],
      capabilities: { hasModelContext: false, hasGetTools: false, hasExecuteTool: false, hasRegisterTool: false, hasWaitForToolsUntil: false },
    };
  }
}

/**
 * Execute one explicitly listed tool inside the page.
 *
 * This is only reached from a Journey step that passed the execution policy.
 * The call is bounded by a timeout and an AbortController (RFC 8.3 FR-EXEC-008).
 */
export async function executeTool(
  page: Page,
  toolName: string,
  input: unknown,
  timeoutMs: number,
): Promise<{ ok: true; result: unknown } | { ok: false; error: string }> {
  try {
    const outcome = await page.evaluate(async ({ name, payload, timeout }) => {
      type NativeTool = { name?: unknown };
      type NativeContext = { getTools?: () => Promise<NativeTool[]>; executeTool?: (tool: NativeTool, input?: unknown, options?: unknown) => Promise<string> };
      const context = (document as Document & { modelContext?: NativeContext }).modelContext;
      if (!context || typeof context.executeTool !== 'function' || typeof context.getTools !== 'function') {
        return { ok: false as const, error: 'This browser does not expose document.modelContext.executeTool.' };
      }
      const tools = await context.getTools();
      const tool = Array.isArray(tools) ? tools.find((candidate) => candidate && candidate.name === name) : undefined;
      if (!tool) return { ok: false as const, error: `Tool "${name}" is not registered in the current page.` };

      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), timeout);
      try {
        const raw = await context.executeTool(tool, payload, { signal: controller.signal });
        return { ok: true as const, result: typeof raw === 'string' ? safeParse(raw) : raw };
      } finally {
        window.clearTimeout(timer);
      }

      function safeParse(value: string): unknown {
        try {
          return JSON.parse(value);
        } catch {
          return value;
        }
      }
    }, { name: toolName, payload: input ?? {}, timeout: timeoutMs });

    return outcome;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Tool execution failed';
    return { ok: false, error: message.slice(0, 2000) };
  }
}

export const MAX_SCHEMA_SIZE_BYTES = MAX_SCHEMA_BYTES;
export const MAX_TOOL_COUNT = MAX_TOOLS;
