/**
 * In-page probe scripts.
 *
 * These run via `page.evaluate()` in the target page's context. They must be
 * self-contained (no external imports) and return plain JSON-serializable data.
 *
 * CRITICAL: Chrome 160+ returns `Tool` platform objects. We read fields
 * individually here and return plain objects — never the raw Tool objects.
 */

// --- Feature detection probe -------------------------------------------------

/**
 * Returns a capability snapshot from inside the page.
 * Keep in sync with `Capabilities` in @webmcp-check/spec.
 */
export const CAPABILITIES_PROBE = `
(() => {
  const ctx = document.modelContext;
  if (!ctx) {
    return {
      hasModelContext: false,
      hasGetTools: false,
      hasExecuteTool: false,
      hasRegisterTool: false,
      hasWaitForToolsUntil: false,
      hasToolChangeEvent: false,
      secureContext: window.isSecureContext,
      looksLikePolyfill: false,
      chromiumVersion: null,
      userAgent: navigator.userAgent,
    };
  }

  // Polyfill markers (common ones we know)
  const polyfillMarkers = ['__webmcpPolyfill', '__isWebMCPPolyfill', 'polyfilled'];
  let looksLikePolyfill = false;
  for (const marker of polyfillMarkers) {
    if (marker in ctx) { looksLikePolyfill = true; break; }
    // Also check if the registry itself has the marker
    try { if (ctx.getTools && marker in ctx.getTools) { looksLikePolyfill = true; break; } } catch {}
  }

  // Heuristic: if every tool we can see is a plain object with enumerable keys,
  // it's almost certainly a polyfill. Platform objects have zero enumerable keys.
  let platformObjectHeuristic = false;
  try {
    const tools = ctx.getTools ? ctx.getTools() : [];
    if (Array.isArray(tools) && tools.length > 0) {
      let plainCount = 0;
      for (const t of tools) {
        try {
          const keys = Object.keys(t);
          if (keys.length > 0) plainCount++;
        } catch {}
      }
      if (plainCount === tools.length) platformObjectHeuristic = true;
    }
  } catch {}

  return {
    hasModelContext: true,
    hasGetTools: typeof ctx.getTools === 'function',
    hasExecuteTool: typeof ctx.executeTool === 'function',
    hasRegisterTool: typeof ctx.registerTool === 'function',
    hasWaitForToolsUntil: typeof ctx.waitForToolsUntil === 'function',
    hasToolChangeEvent: 'ontoolchange' in ctx,
    secureContext: window.isSecureContext,
    looksLikePolyfill: looksLikePolyfill || platformObjectHeuristic,
    chromiumVersion: null, // filled by outer script from UA
    userAgent: navigator.userAgent,
  };
})()
`;

// --- Tool surface extraction probe ------------------------------------------

/**
 * Extracts the tool surface as plain objects.
 *
 * Reads fields individually to survive the Chrome 160 platform object trap.
 * Returns an array of plain objects matching NormalizedTool shape (minus
 * the encoding/note fields which are added by the outer normalization).
 */
export const EXTRACT_TOOLS_PROBE = `
(() => {
  const ctx = document.modelContext;
  if (!ctx || typeof ctx.getTools !== 'function') return [];

  let rawTools = [];
  try { rawTools = ctx.getTools(); } catch { return []; }
  if (!Array.isArray(rawTools)) return [];

  const out = [];
  for (const raw of rawTools) {
    if (!raw || typeof raw !== 'object') continue;

    // Read fields individually — platform objects have zero enumerable keys
    const name = typeof raw.name === 'string' ? raw.name : '';
    if (!name) continue;

    const title = typeof raw.title === 'string' ? raw.title : undefined;
    const description = typeof raw.description === 'string' ? raw.description : '';

    // inputSchema: object | stringified | null | undefined
    let inputSchema = raw.inputSchema;
    let inputSchemaEncoding = 'absent';
    if (inputSchema === undefined) { inputSchemaEncoding = 'absent'; inputSchema = null; }
    else if (inputSchema === null) { inputSchemaEncoding = 'absent'; }
    else if (typeof inputSchema === 'string') { inputSchemaEncoding = 'stringified'; }
    else if (typeof inputSchema === 'object') { inputSchemaEncoding = 'object'; }
    else { inputSchemaEncoding = 'other'; }

    // outputSchema: same logic
    let outputSchema = raw.outputSchema;
    let outputSchemaEncoding = 'absent';
    if (outputSchema === undefined) { outputSchemaEncoding = 'absent'; outputSchema = null; }
    else if (outputSchema === null) { outputSchemaEncoding = 'absent'; }
    else if (typeof outputSchema === 'string') { outputSchemaEncoding = 'stringified'; }
    else if (typeof outputSchema === 'object') { outputSchemaEncoding = 'object'; }
    else { outputSchemaEncoding = 'other'; }

    // annotations: object | null | undefined
    let annotations = raw.annotations;
    if (annotations === undefined || annotations === null) annotations = null;
    else if (typeof annotations !== 'object') annotations = null;

    // origin & legacy window
    const origin = typeof raw.origin === 'string' ? raw.origin : undefined;
    const legacyWindowPresent = 'window' in raw;

    // Platform object detection
    let wasPlatformObject = false;
    try { if (Object.keys(raw).length === 0 && typeof raw.name === 'string') wasPlatformObject = true; } catch {}

    out.push({
      name,
      ...(title !== undefined ? { title } : {}),
      description,
      inputSchema,
      outputSchema,
      annotations,
      ...(origin !== undefined ? { origin } : {}),
      inputSchemaEncoding,
      outputSchemaEncoding,
      wasPlatformObject,
      legacyWindowPresent,
    });
  }
  return out;
})()
`;

// --- Wait-for-readiness probe -----------------------------------------------

/**
 * Uses `waitForToolsUntil` when available to bound the wait for late
 * registrations (SPA route changes, async registration). Returns the
 * capability snapshot after the wait.
 */
export const WAIT_FOR_TOOLS_PROBE = `
(async () => {
  const ctx = document.modelContext;
  if (!ctx || typeof ctx.waitForToolsUntil !== 'function') return null;

  // Give the page a bounded moment to settle. The caller can pass a custom
  // promise via a global, but for the generic scan we just wait a short tick.
  try {
    await ctx.waitForToolsUntil(new Promise(r => setTimeout(r, 500)));
  } catch {}
  return null; // caller re-runs capabilities probe
})()
`;

// --- Declarative form scan probe --------------------------------------------

/**
 * Scans the document for declarative <form toolname="..."> markup.
 * Runs in the page context, returns plain objects.
 */
export const DECLARATIVE_PROBE = `
(() => {
  const forms = document.querySelectorAll('form[toolname]');
  const out = [];
  for (const form of forms) {
    const toolname = form.getAttribute('toolname');
    if (!toolname) continue;
    const tooldescription = form.getAttribute('tooldescription') || '';
    const autoSubmit = form.hasAttribute('toolautosubmit');

    const params = [];
    const inputs = form.querySelectorAll('input[name], select[name], textarea[name]');
    for (const input of inputs) {
      const name = input.getAttribute('name');
      if (!name) continue;
      const description = input.getAttribute('toolparamdescription') || '';
      const type = input.tagName.toLowerCase() === 'select' ? 'select' : (input.type || 'text');
      params.push({ name, description, type });
    }

    out.push({
      name: toolname,
      description: tooldescription,
      autoSubmit,
      params,
      // The browser builds the schema from the form; we note it's declarative.
      source: 'declarative',
    });
  }
  return out;
})()
`;

// --- Permissions-Policy check ------------------------------------------------

export const PERMISSIONS_POLICY_PROBE = `
(() => {
  // Check if the 'tools' feature is disabled via Permissions-Policy
  try {
    const policy = document.featurePolicy || document.permissionsPolicy;
    if (policy && typeof policy.allowsFeature === 'function') {
      return { toolsAllowed: policy.allowsFeature('tools', self.origin) };
    }
  } catch {}
  return { toolsAllowed: true }; // assume allowed if we can't check
})()
`;