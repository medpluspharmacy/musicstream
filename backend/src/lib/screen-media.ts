import fsp from "node:fs/promises";
import { HttpError } from "./http-error.js";
import { sniffImage } from "./branding.js";

/** Seconds on screen when a playlist item doesn't set its own. Documents: per page. */
export const DEFAULT_SECONDS = { image: 10, document: 10, webpage: 30 } as const;

/**
 * Works out an image or PDF from the file's first bytes, never its name or the
 * browser's claim. SVG is refused because it can carry scripts.
 */
export async function sniffScreenFile(filePath: string): Promise<{ kind: "image" | "document"; mime: string; ext: string } | null> {
  const image = await sniffImage(filePath);
  if (image) return { kind: "image", ...image };
  const fh = await fsp.open(filePath, "r");
  try {
    const buf = Buffer.alloc(8);
    await fh.read(buf, 0, 8, 0);
    if (buf.toString("ascii", 0, 6) === "GIF87a" || buf.toString("ascii", 0, 6) === "GIF89a") return { kind: "image", mime: "image/gif", ext: ".gif" };
    if (buf.toString("ascii", 0, 5) === "%PDF-") return { kind: "document", mime: "application/pdf", ext: ".pdf" };
    return null;
  } finally {
    await fh.close();
  }
}

/** A web page address for screens: http(s) only, no embedded sign-in details. */
export function normalizeWebPageUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) throw new HttpError(400, "Enter the web page address");
  if (raw.length > 2000) throw new HttpError(400, "That address is too long");
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new HttpError(400, "Enter a full address starting with https://");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new HttpError(400, "The address must start with https:// or http://");
  if (url.username || url.password) throw new HttpError(400, "Leave sign-in details out of the address");
  return url.href;
}
