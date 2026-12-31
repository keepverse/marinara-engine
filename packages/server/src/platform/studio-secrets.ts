// Studio's synchronous, Node-backed console signing and sealed delivery receipts.
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { deriveServerKey } from "../utils/crypto.js";

// Per-process secret. Restarting Studio invalidates the open console sessions.
const processSecret = randomBytes(32);

export function signStudioConsoleToken(encoded: string): string {
  return createHmac("sha256", processSecret).update(encoded).digest("base64url");
}

const key = () => deriveServerKey("game/inventory/delivery/v1");

export function inventoryPermission(payload: string): string {
  return createHmac("sha256", key()).update(payload).digest("hex");
}

export function sealInventoryReceipt(scope: Buffer, results: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(scope);
  return Buffer.concat([iv, cipher.update(results), cipher.final(), cipher.getAuthTag()]).toString("base64");
}

export function openInventoryReceipt(scope: Buffer, bytes: Buffer): Buffer | undefined {
  const decipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12));
  decipher.setAAD(scope);
  decipher.setAuthTag(bytes.subarray(-16));
  try {
    return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]);
  } catch {
    return;
  }
}
