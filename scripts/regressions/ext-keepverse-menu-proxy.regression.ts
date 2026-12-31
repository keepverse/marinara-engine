import assert from "node:assert/strict";
import Fastify from "../../packages/server/node_modules/fastify/fastify.js";
import {
  keepverseStudioApiAllowlisted,
  keepverseUnifiedApiAllowlisted,
  registerKeepverseMenuProxy,
} from "../../packages/server/src/services/game/ext/keepverse-menu-proxy.service.js";

assert.equal(keepverseStudioApiAllowlisted("GET", "locales/en"), false);
assert.equal(keepverseStudioApiAllowlisted("POST", "sessions/chat:a/actor"), true);
assert.equal(keepverseStudioApiAllowlisted("GET", "sessions/chat:a/actor"), true);
assert.equal(keepverseStudioApiAllowlisted("POST", "sessions/chat:a/world"), true);
assert.equal(keepverseStudioApiAllowlisted("GET", "sessions/chat:a/bags/actor-1"), true);
assert.equal(keepverseStudioApiAllowlisted("POST", "sessions/chat:a/bags/actor-1/add"), true);
assert.equal(keepverseStudioApiAllowlisted("GET", "loot/marked/89"), true);
assert.equal(keepverseStudioApiAllowlisted("GET", "sessions/chat:a/sheets/pc:chat:a"), false);
assert.equal(keepverseStudioApiAllowlisted("POST", "sessions/chat:a/sheets"), false);
assert.equal(keepverseStudioApiAllowlisted("POST", "sessions/chat:a/sheets/pc:chat:a/allocate"), false);
assert.equal(keepverseStudioApiAllowlisted("POST", "players"), false);
assert.equal(keepverseUnifiedApiAllowlisted("GET", "actors/actor-1/sheet"), true);
assert.equal(keepverseUnifiedApiAllowlisted("GET", "actors/actor-1/derived"), true);
assert.equal(keepverseUnifiedApiAllowlisted("POST", "actors/actor-1/attributes/allocate"), true);
assert.equal(keepverseUnifiedApiAllowlisted("POST", "actors/actor-1/auras/enable"), true);
assert.equal(keepverseUnifiedApiAllowlisted("GET", "actors/actor-1/auras"), true);
assert.equal(keepverseUnifiedApiAllowlisted("POST", "characters"), true);
assert.equal(keepverseUnifiedApiAllowlisted("GET", "unique/actors"), true);
assert.equal(keepverseUnifiedApiAllowlisted("POST", "unique/actors/actor-1/xp"), true);
assert.equal(keepverseUnifiedApiAllowlisted("GET", "catalogs/actor-surface"), true);
assert.equal(keepverseUnifiedApiAllowlisted("GET", "auras"), true);
assert.equal(keepverseUnifiedApiAllowlisted("GET", "players"), true);
assert.equal(keepverseUnifiedApiAllowlisted("GET", "aptitudes/1"), true);
assert.equal(keepverseUnifiedApiAllowlisted("GET", "passive-tree/1"), true);
assert.equal(keepverseUnifiedApiAllowlisted("POST", "passive-tree/allocate"), true);
assert.equal(keepverseUnifiedApiAllowlisted("POST", "passive-tree/1/preview"), true);
assert.equal(keepverseUnifiedApiAllowlisted("GET", "souls/1"), true);
assert.equal(keepverseUnifiedApiAllowlisted("DELETE", "passive-tree/allocate"), false);
assert.equal(keepverseUnifiedApiAllowlisted("POST", "actors/actor-1/sheet"), false);
assert.equal(keepverseUnifiedApiAllowlisted("POST", "old-route"), false);

// P0 boot regression: registering the fork proxy must not collide with upstream
// POST /api/characters (charactersRoutes prefix).
const app = Fastify();
app.post("/api/characters", async () => ({ upstream: true }));
registerKeepverseMenuProxy(app);
await app.ready();
assert.equal(app.hasRoute({ method: "POST", url: "/api/characters" }), true);
assert.equal(app.hasRoute({ method: "POST", url: "/keepverse-api/characters" }), true);
const upstream = await app.inject({ method: "POST", url: "/api/characters", payload: {} });
assert.equal(upstream.statusCode, 200);
assert.equal(upstream.json().upstream, true);
const oldSheet = await app.inject({ method: "GET", url: "/api/studio/sessions/s1/sheets/pc-1" });
assert.equal(oldSheet.statusCode, 404);
const oldSheetPost = await app.inject({ method: "POST", url: "/api/studio/sessions/s1/sheets" });
assert.equal(oldSheetPost.statusCode, 404);
await app.close();

console.log("ext-keepverse-menu-proxy: ok");
