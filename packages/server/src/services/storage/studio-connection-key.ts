import { dirname } from "../../platform/host-path.js";

/** Resolve the linked provider in the Studio profile that owns this game. */
export async function studioConnectionKey(row: { provider?: string }) {
  if (!process.env.DSS_GAME_INSTANCE || !process.env.DATA_DIR || row.provider !== "custom") return;
  const module = new URL("../../../../../../rpg/models.mjs", import.meta.url);
  const { linkedKey } = await import(module.href);
  return linkedKey(dirname(process.env.DATA_DIR), row) as string | undefined;
}
