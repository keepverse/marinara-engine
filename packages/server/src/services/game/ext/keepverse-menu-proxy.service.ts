// Dynamic Story Studio fork — same-origin host for the Keepverse character menu.
// Marinara CSP frame-src is 'self', so Game Mode cannot iframe Keepverse :5088.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

const DEFAULT_KEEPVERSE_URL = "http://127.0.0.1:5088";
export const KEEPVERSE_MENU_PREFIX = "/keepverse-menu";

const MENU_FRAME_CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
].join("; ");

const STUDIO_API_ALLOWLIST: ReadonlyArray<{ readonly pattern: RegExp; readonly methods: readonly string[] }> = [
  { pattern: /^sessions\/[^/]+\/actor$/, methods: ["GET", "POST"] },
  { pattern: /^sessions\/[^/]+\/world$/, methods: ["GET", "POST"] },
  { pattern: /^sessions\/[^/]+\/bags\/[^/]+$/, methods: ["GET"] },
  { pattern: /^sessions\/[^/]+\/bags\/[^/]+\/(add|remove)$/, methods: ["POST"] },
  { pattern: /^loot\/marked\/[0-9]+$/, methods: ["GET"] },
];

/** AE-4.6 — unified actor/gate allowlist for same-origin embedded sheet traffic (not under
 * `/api/studio`). Old Studio sheet routes are deliberately absent and answer 404. */
const UNIFIED_API_ALLOWLIST: ReadonlyArray<{ readonly pattern: RegExp; readonly methods: readonly string[] }> = [
  { pattern: /^actors\/[^/]+\/(sheet|derived)$/, methods: ["GET"] },
  { pattern: /^actors\/[^/]+\/(attributes\/allocate|loadout|auras\/enable|auras\/disable|auras|unlock\/discard)$/, methods: ["GET", "POST"] },
  { pattern: /^actors\/[^/]+\/auras$/, methods: ["GET"] },
  { pattern: /^characters$/, methods: ["POST"] },
  { pattern: /^unique\/actors(?:\/[^/]+(?:\/(xp|lock|nickname|equipment))?)?$/, methods: ["GET", "POST"] },
  { pattern: /^catalogs\/[A-Za-z0-9-]+$/, methods: ["GET"] },
  { pattern: /^auras$/, methods: ["GET"] },
  { pattern: /^aptitudes\/unique\/[^/]+$/, methods: ["GET"] },
  { pattern: /^aptitudes\/unique\/allocate$/, methods: ["POST"] },
  { pattern: /^aptitudes\/[0-9]+$/, methods: ["GET"] },
  { pattern: /^players$/, methods: ["GET"] },
  { pattern: /^souls\/[0-9]+$/, methods: ["GET"] },
  { pattern: /^passive-tree\/[0-9]+$/, methods: ["GET"] },
  { pattern: /^passive-tree\/[0-9]+\/preview$/, methods: ["POST"] },
  { pattern: /^passive-tree\/allocate$/, methods: ["POST"] },
];

export function keepverseBaseUrl(): string {
  const raw = process.env.KEEPVERSE_URL?.trim() || DEFAULT_KEEPVERSE_URL;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return DEFAULT_KEEPVERSE_URL;
    return raw.replace(/\/+$/, "");
  } catch {
    return DEFAULT_KEEPVERSE_URL;
  }
}

export function keepverseStudioApiAllowlisted(method: string, wildcard: string): boolean {
  return STUDIO_API_ALLOWLIST.some((entry) => entry.methods.includes(method) && entry.pattern.test(wildcard));
}

function requestQuery(request: FastifyRequest): string {
  const rawUrl = request.raw.url ?? "";
  const queryIndex = rawUrl.indexOf("?");
  return queryIndex >= 0 ? rawUrl.slice(queryIndex) : "";
}

function applyMenuFrameHeaders(reply: FastifyReply): void {
  reply.header("X-Frame-Options", "SAMEORIGIN");
  reply.header("Content-Security-Policy", MENU_FRAME_CSP);
}

async function proxyKeepverse(
  request: FastifyRequest,
  reply: FastifyReply,
  targetPath: string,
  frameDocument: boolean,
): Promise<unknown> {
  const method = request.method.toUpperCase();
  const target = `${keepverseBaseUrl()}${targetPath}${requestQuery(request)}`;
  const headers: Record<string, string> = {};
  if (typeof request.headers.accept === "string") headers.accept = request.headers.accept;
  if (typeof request.headers["content-type"] === "string") {
    headers["content-type"] = request.headers["content-type"];
  }
  let body: string | undefined;
  if (method !== "GET" && method !== "HEAD" && request.body !== undefined && request.body !== null) {
    body = typeof request.body === "string" ? request.body : JSON.stringify(request.body);
  }
  try {
    const response = await fetch(target, {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(15_000),
    });
    const buffer = Buffer.from(await response.arrayBuffer());
    reply.code(response.status);
    const contentType = response.headers.get("content-type");
    if (contentType) reply.header("content-type", contentType);
    if (frameDocument) applyMenuFrameHeaders(reply);
    return reply.send(buffer);
  } catch (error) {
    return reply.code(502).send({
      ok: false,
      error: "keepverse_host_unavailable",
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

function menuTargetPath(wildcard: string): string | null {
  const relative = wildcard.replace(/^\/+/, "");
  if (relative.includes("..") || relative.includes("\\")) return null;
  return relative.length === 0 ? "/" : `/${relative}`;
}

function proxyUnifiedApi(request: FastifyRequest, reply: FastifyReply, wildcard: string): Promise<unknown> {
  const method = request.method.toUpperCase();
  if (wildcard.includes("..") || wildcard.includes("\\")) {
    return Promise.resolve(reply.code(403).send({ ok: false, error: "keepverse_api_path_forbidden" }));
  }
  if (!keepverseUnifiedApiAllowlisted(method, wildcard)) {
    return Promise.resolve(reply.code(404).send({ ok: false, error: "keepverse_api_not_allowed" }));
  }
  return proxyKeepverse(request, reply, `/api/${wildcard}`, false);
}

export function keepverseUnifiedApiAllowlisted(method: string, wildcard: string): boolean {
  return UNIFIED_API_ALLOWLIST.some((entry) => entry.methods.includes(method) && entry.pattern.test(wildcard));
}

export function registerKeepverseMenuProxy(app: FastifyInstance): void {
  app.get(KEEPVERSE_MENU_PREFIX, async (_request, reply) => {
    return reply.redirect(`${KEEPVERSE_MENU_PREFIX}/`);
  });

  app.all(`${KEEPVERSE_MENU_PREFIX}/`, async (request, reply) => {
    return proxyKeepverse(request, reply, "/", true);
  });

  app.all(`${KEEPVERSE_MENU_PREFIX}/*`, async (request, reply) => {
    const wildcard = (request.params as { "*"?: string })["*"] ?? "";
    const targetPath = menuTargetPath(wildcard);
    if (targetPath === null) {
      return reply.code(403).send({ ok: false, error: "keepverse_menu_path_forbidden" });
    }
    return proxyKeepverse(request, reply, targetPath, true);
  });

  app.all("/api/studio/*", async (request, reply) => {
    const wildcard = (request.params as { "*"?: string })["*"] ?? "";
    const method = request.method.toUpperCase();
    if (!keepverseStudioApiAllowlisted(method, wildcard)) {
      return reply.code(404).send({ ok: false, error: "keepverse_studio_api_not_allowed" });
    }
    return proxyKeepverse(request, reply, `/api/studio/${wildcard}`, false);
  });

  app.all("/api/actors/*", async (request, reply) => {
    const wildcard = (request.params as { "*"?: string })["*"] ?? "";
    return proxyUnifiedApi(request, reply, `actors/${wildcard}`);
  });
  // P0 (CP4 re-audit): upstream charactersRoutes owns exact POST /api/characters, so the
  // embedded sheet calls the fork-owned `/keepverse-api/characters` path which rewrites to
  // Keepverse `/api/characters`; no root Fastify route collision.
  app.post("/keepverse-api/characters", async (request, reply) => {
    const method = request.method.toUpperCase();
    if (!keepverseUnifiedApiAllowlisted(method, "characters")) {
      return reply.code(404).send({ ok: false, error: "keepverse_api_not_allowed" });
    }
    return proxyKeepverse(request, reply, "/api/characters", false);
  });
  app.all("/api/unique/*", async (request, reply) => {
    const wildcard = (request.params as { "*"?: string })["*"] ?? "";
    return proxyUnifiedApi(request, reply, `unique/${wildcard}`);
  });
  app.all("/api/catalogs/*", async (request, reply) => {
    const wildcard = (request.params as { "*"?: string })["*"] ?? "";
    return proxyUnifiedApi(request, reply, `catalogs/${wildcard}`);
  });
  app.get("/api/auras", async (request, reply) => {
    return proxyUnifiedApi(request, reply, "auras");
  });
  app.get("/api/players", async (request, reply) => {
    return proxyUnifiedApi(request, reply, "players");
  });
  app.all("/api/aptitudes/*", async (request, reply) => {
    const wildcard = (request.params as { "*"?: string })["*"] ?? "";
    return proxyUnifiedApi(request, reply, `aptitudes/${wildcard}`);
  });
  app.all("/api/passive-tree/*", async (request, reply) => {
    const wildcard = (request.params as { "*"?: string })["*"] ?? "";
    return proxyUnifiedApi(request, reply, `passive-tree/${wildcard}`);
  });
  app.all("/api/souls/*", async (request, reply) => {
    const wildcard = (request.params as { "*"?: string })["*"] ?? "";
    return proxyUnifiedApi(request, reply, `souls/${wildcard}`);
  });
}
