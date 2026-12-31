// One place that decides whether a request may act on a running game as the operator.
// Until now three copies of this check existed and they had drifted: studio-god.ts built
// `"http://127.0.0.1:" + process.env.PORT` while intimacy.routes.ts built
// `http://127.0.0.1:${process.env.PORT ?? ""}`, so an unset PORT produced an origin no browser
// sends and every operator route answered 403 while the server was listening fine on getPort().
// docs/god-mode/08-independent-audit.md D2.
import { safeCompareString } from "../../platform/safe-compare.js";
import { signStudioConsoleToken as sign } from "../../platform/studio-secrets.js";
import type { FastifyRequest } from "fastify";
import { getPort } from "../../config/runtime-config.js";

/** Lane a request came through. `agent` is the CLI/Orca path; `console` is the in-game panel. */
export type GodLane = "agent" | "console";

const CONSOLE_TOKEN_VERSION = 1;
/** Long enough for one editing session, short enough that a stale tab cannot write tomorrow. */
export const CONSOLE_TOKEN_TTL_MS = 30 * 60 * 1000;

/** Constant-time compare of a header value against a configured secret. */
export function safeEqualHeader(a: unknown, b: string): boolean {
  return typeof a === "string" && safeCompareString(a, b);
}

/** Loopback origin on the configured port plus the app's CSRF header. */
export function isLocalRequest(headers: Record<string, unknown>): boolean {
  const origin = headers.origin;
  if (typeof origin !== "string" || headers["x-marinara-csrf"] !== "1") return false;
  const port = getPort();
  // Both spellings reach a loopback server, and the game is opened from either.
  return origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
}

/**
 * Which operator lane this request carries, or null when it carries none.
 *
 * `agent` needs DSS_GOD_KEY. `console` needs a token minted for this exact chat by
 * `mintConsoleToken`. Either is decided only after the loopback+CSRF check, so a request from
 * another origin cannot be promoted by presenting a key.
 */
export function godLane(headers: Record<string, unknown>, chatId: string | null): GodLane | null {
  if (!isLocalRequest(headers)) return null;
  const key = process.env.DSS_GOD_KEY;
  if (key && safeEqualHeader(headers["x-dss-god"], key)) return "agent";
  const token = headers["x-dss-console"];
  if (typeof token === "string" && chatId && verifyConsoleToken(token, chatId)) return "console";
  return null;
}

export function isOperatorRequest(req: FastifyRequest, chatId: string | null = null): boolean {
  return godLane(req.headers as Record<string, unknown>, chatId) !== null;
}

interface ConsoleTokenPayload {
  v: number;
  chatId: string;
  instance: string;
  exp: number;
  grant: string;
}

/**
 * Mint a scoped, expiring token for the in-game panel.
 *
 * What this buys, and what it does not: it keeps DSS_GOD_KEY out of the browser bundle, it binds
 * every mint to one chatId, and it lets the journal name the lane. It is **not** an authorization
 * boundary — anything already able to reach loopback with the CSRF header can mint one for any
 * chat. See docs/god-mode/03-operator-api.md §5.
 */
export function mintConsoleToken(chatId: string, grant = "content"): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + CONSOLE_TOKEN_TTL_MS;
  const payload: ConsoleTokenPayload = {
    v: CONSOLE_TOKEN_VERSION,
    chatId,
    instance: process.env.DSS_GAME_INSTANCE ?? "",
    exp: expiresAt,
    grant,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return { token: `${encoded}.${sign(encoded)}`, expiresAt };
}

/** Verify a token for this chat. Expiry is inside the signed payload, so it cannot be edited. */
export function verifyConsoleToken(token: string, chatId: string): boolean {
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const encoded = token.slice(0, dot);
  const mac = token.slice(dot + 1);
  if (!safeEqualHeader(mac, sign(encoded))) return false;
  let payload: ConsoleTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as ConsoleTokenPayload;
  } catch {
    return false;
  }
  if (payload.v !== CONSOLE_TOKEN_VERSION) return false;
  if (payload.chatId !== chatId) return false;
  if ((process.env.DSS_GAME_INSTANCE ?? "") !== payload.instance) return false;
  if (!Number.isFinite(payload.exp) || payload.exp <= Date.now()) return false;
  return true;
}
